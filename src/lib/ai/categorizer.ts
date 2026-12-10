import { GoogleGenAI } from "@google/genai";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import {
  categories,
  categorizationRules,
  transactions,
  workspaceIntegrations,
} from "@/db/schema";
import { decryptSecret } from "@/lib/crypto";

// Ordem de preferência: modelos gratuitos mais rápidos e com maior cota/contexto primeiro
const GEMINI_MODEL_FALLBACK = [
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.0-flash",
] as const;

export interface AutoCategorizeResult {
  categorizedByRules: number;
  categorizedByGemini: number;
  remainingUncategorized: number;
  geminiConfigured: boolean;
  modelUsed?: string;
  geminiError?: string;
}

/**
 * Busca a GEMINI_API_KEY do Workspace (criptografada no banco) ou faz fallback para process.env.
 */
export async function resolveGeminiApiKey(
  workspaceId: string
): Promise<string | null> {
  const [integration] = await db
    .select()
    .from(workspaceIntegrations)
    .where(
      and(
        eq(workspaceIntegrations.workspaceId, workspaceId),
        eq(workspaceIntegrations.provider, "gemini"),
        eq(workspaceIntegrations.isEnabled, true)
      )
    )
    .limit(1);

  if (integration) {
    try {
      const decrypted = decryptSecret<{ apiKey?: string }>({
        encryptedPayload: integration.encryptedPayload,
        iv: integration.iv,
        authTag: integration.authTag,
      });
      if (decrypted.apiKey?.trim()) {
        return decrypted.apiKey.trim();
      }
    } catch {
      // Fallback para variável de ambiente se falhar descriptografia
    }
  }

  return process.env.GEMINI_API_KEY?.trim() || null;
}

function matchesRule(
  rawDesc: string,
  cleanDesc: string,
  pattern: string,
  matchType: string
): boolean {
  const haystackRaw = rawDesc.toLowerCase();
  const haystackClean = cleanDesc.toLowerCase();
  const needle = pattern.trim().toLowerCase();
  if (!needle) return false;

  if (matchType === "exact") {
    return haystackRaw === needle || haystackClean === needle;
  }

  if (matchType === "regex") {
    try {
      const re = new RegExp(pattern, "i");
      return re.test(rawDesc) || re.test(cleanDesc);
    } catch {
      return false;
    }
  }

  return haystackRaw.includes(needle) || haystackClean.includes(needle);
}

/**
 * Normaliza a descrição para agrupar transações do mesmo estabelecimento
 * (remove números de parcela 03/12, códigos longos e espaços extras).
 */
function merchantGroupKey(type: string, rawDescription: string): string {
  const normalized = rawDescription
    .toLowerCase()
    .replace(/\b\d{1,2}\s*\/\s*\d{1,2}\b/g, "") // remove parcelas 3/12
    .replace(/\b\d{4,}\b/g, "") // remove códigos/filiais numéricas longas
    .replace(/[^a-zà-ú0-9\s*]/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);

  return `${type}::${normalized || rawDescription.toLowerCase().slice(0, 40)}`;
}

/**
 * Camada 1: Aplica regras determinísticas do workspace em lote (agrupando UPDATEs por regra).
 */
export async function applyWorkspaceRules(
  workspaceId: string
): Promise<number> {
  const [rules, uncategorized] = await Promise.all([
    db
      .select()
      .from(categorizationRules)
      .where(eq(categorizationRules.workspaceId, workspaceId))
      .orderBy(asc(categorizationRules.priority)),
    db
      .select({
        id: transactions.id,
        rawDescription: transactions.rawDescription,
        cleanDescription: transactions.cleanDescription,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.workspaceId, workspaceId),
          isNull(transactions.categoryId),
          inArray(transactions.type, ["expense", "income"])
        )
      ),
  ]);

  if (rules.length === 0 || uncategorized.length === 0) return 0;

  // Agrupa IDs por regra para fazer 1 único UPDATE por regra no Neon
  const idsByRule = new Map<string, string[]>();
  const ruleMap = new Map(rules.map((r) => [r.id, r]));
  let matchedCount = 0;

  for (const tx of uncategorized) {
    const rule = rules.find((r) =>
      matchesRule(
        tx.rawDescription,
        tx.cleanDescription,
        r.matchPattern,
        r.matchType
      )
    );
    if (!rule) continue;

    const list = idsByRule.get(rule.id) ?? [];
    list.push(tx.id);
    idsByRule.set(rule.id, list);
    matchedCount += 1;
  }

  for (const [ruleId, ids] of idsByRule.entries()) {
    const rule = ruleMap.get(ruleId);
    if (!rule || ids.length === 0) continue;

    await db
      .update(transactions)
      .set({
        categoryId: rule.categoryId,
        ...(rule.cleanNameOverride
          ? { cleanDescription: rule.cleanNameOverride }
          : {}),
        categorizedBy: "rule",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(transactions.workspaceId, workspaceId),
          inArray(transactions.id, ids)
        )
      );
  }

  return matchedCount;
}

interface GeminiGroupItem {
  k: string; // group key index ("g0", "g1", ...)
  c: string | null; // categoryId
  n?: string; // cleanDescription
}

async function callGeminiWithFallback(
  apiKey: string,
  prompt: string
): Promise<{ text: string; modelUsed: string }> {
  const ai = new GoogleGenAI({ apiKey });
  let lastError: unknown = null;

  for (const model of GEMINI_MODEL_FALLBACK) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          temperature: 0.1,
        },
      });
      return { text: response.text?.trim() ?? "[]", modelUsed: model };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRetryable =
        msg.includes("503") ||
        msg.includes("429") ||
        msg.includes("404") ||
        msg.includes("UNAVAILABLE") ||
        msg.includes("RESOURCE_EXHAUSTED");

      if (!isRetryable) throw err;
      // Continua para o próximo modelo gratuito no fallback
    }
  }

  throw lastError ?? new Error("Nenhum modelo Gemini disponível no momento.");
}

/**
 * Camada 1 (Regras) + Camada 2 (Google Gemini agrupado por estabelecimento + fallback de modelos).
 */
export async function runAutoCategorization(
  workspaceId: string
): Promise<AutoCategorizeResult> {
  // Camada 1: Regras rápidas (0ms, custo zero)
  const categorizedByRules = await applyWorkspaceRules(workspaceId);

  // Busca somente os campos necessários das transações sem categoria
  const pending = await db
    .select({
      id: transactions.id,
      type: transactions.type,
      rawDescription: transactions.rawDescription,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.workspaceId, workspaceId),
        isNull(transactions.categoryId),
        inArray(transactions.type, ["expense", "income"])
      )
    );

  const apiKey = await resolveGeminiApiKey(workspaceId);

  if (pending.length === 0) {
    return {
      categorizedByRules,
      categorizedByGemini: 0,
      remainingUncategorized: 0,
      geminiConfigured: Boolean(apiKey),
    };
  }

  if (!apiKey) {
    return {
      categorizedByRules,
      categorizedByGemini: 0,
      remainingUncategorized: pending.length,
      geminiConfigured: false,
    };
  }

  // Agrupa por estabelecimento único para economizar ~80% dos tokens e classificar centenas de txs em 1 chamada!
  const groupsMap = new Map<
    string,
    { type: string; sample: string; txIds: string[] }
  >();

  for (const tx of pending) {
    const key = merchantGroupKey(tx.type, tx.rawDescription);
    const existing = groupsMap.get(key);
    if (existing) {
      existing.txIds.push(tx.id);
    } else {
      groupsMap.set(key, {
        type: tx.type,
        sample: tx.rawDescription,
        txIds: [tx.id],
      });
    }
  }

  // Envia até 80 estabelecimentos únicos por chamada (facilmente cobre 250–500 transações reais!)
  const groupEntries = Array.from(groupsMap.values()).slice(0, 80);

  const wsCategories = await db
    .select({
      id: categories.id,
      name: categories.name,
      kind: categories.kind,
    })
    .from(categories)
    .where(eq(categories.workspaceId, workspaceId));

  const validCategoryIds = new Set(wsCategories.map((c) => c.id));

  // Payload super compacto para reduzir latência e uso de tokens
  const compactCats = wsCategories.map((c) => ({
    id: c.id,
    name: c.name,
    kind: c.kind,
  }));

  const compactItems = groupEntries.map((g, idx) => ({
    k: `g${idx}`,
    t: g.type,
    d: g.sample,
  }));

  const prompt = `Classifique cada estabelecimento bancário brasileiro em UMA categoria da lista (respeitando kind="expense" para t="expense" e kind="income" para t="income") e limpe o nome do estabelecimento (remova códigos de maquininha como PG*, MP*, EC*, números de filial).

Categorias: ${JSON.stringify(compactCats)}

Itens: ${JSON.stringify(compactItems)}

Retorne APENAS um array JSON: [{"k":"g0","c":"categoryId_ou_null","n":"Nome Limpo"}]`;

  try {
    const { text, modelUsed } = await callGeminiWithFallback(apiKey, prompt);
    const parsed = JSON.parse(text) as GeminiGroupItem[];

    let categorizedByGemini = 0;

    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (!item?.k || !item.c || !validCategoryIds.has(item.c)) continue;
        const idx = Number.parseInt(item.k.replace(/^g/, ""), 10);
        const group = groupEntries[idx];
        if (!group || group.txIds.length === 0) continue;

        await db
          .update(transactions)
          .set({
            categoryId: item.c,
            ...(item.n?.trim() ? { cleanDescription: item.n.trim() } : {}),
            categorizedBy: "gemini",
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(transactions.workspaceId, workspaceId),
              inArray(transactions.id, group.txIds)
            )
          );

        categorizedByGemini += group.txIds.length;
      }
    }

    return {
      categorizedByRules,
      categorizedByGemini,
      remainingUncategorized: Math.max(0, pending.length - categorizedByGemini),
      geminiConfigured: true,
      modelUsed,
    };
  } catch (err) {
    return {
      categorizedByRules,
      categorizedByGemini: 0,
      remainingUncategorized: pending.length,
      geminiConfigured: true,
      geminiError:
        err instanceof Error
          ? err.message
          : "Erro ao consultar a API do Google Gemini.",
    };
  }
}
