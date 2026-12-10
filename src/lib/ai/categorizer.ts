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

export interface AutoCategorizeResult {
  categorizedByRules: number;
  categorizedByGemini: number;
  remainingUncategorized: number;
  geminiConfigured: boolean;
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

  // Default: 'contains'
  return haystackRaw.includes(needle) || haystackClean.includes(needle);
}

/**
 * Camada 1: Aplica regras determinísticas do workspace às transações sem categoria.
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
      .select()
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

  let matchedCount = 0;

  for (const tx of uncategorized) {
    const rule = rules.find((r) =>
      matchesRule(tx.rawDescription, tx.cleanDescription, r.matchPattern, r.matchType)
    );

    if (rule) {
      await db
        .update(transactions)
        .set({
          categoryId: rule.categoryId,
          cleanDescription: rule.cleanNameOverride || tx.cleanDescription,
          categorizedBy: "rule",
          updatedAt: new Date(),
        })
        .where(eq(transactions.id, tx.id));
      matchedCount += 1;
    }
  }

  return matchedCount;
}

interface GeminiBatchItem {
  id: string;
  categoryId: string | null;
  cleanDescription?: string;
}

/**
 * Camada 1 (Regras) + Camada 2 (Google Gemini API em lote) para o Workspace.
 */
export async function runAutoCategorization(
  workspaceId: string
): Promise<AutoCategorizeResult> {
  // Camada 1: Regras rápidas (0ms, custo zero)
  const categorizedByRules = await applyWorkspaceRules(workspaceId);

  // Busca o que ainda ficou sem categoria
  const pending = await db
    .select()
    .from(transactions)
    .where(
      and(
        eq(transactions.workspaceId, workspaceId),
        isNull(transactions.categoryId),
        inArray(transactions.type, ["expense", "income"])
      )
    )
    .limit(30);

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

  const wsCategories = await db
    .select({
      id: categories.id,
      name: categories.name,
      kind: categories.kind,
    })
    .from(categories)
    .where(eq(categories.workspaceId, workspaceId));

  const validCategoryIds = new Set(wsCategories.map((c) => c.id));

  const prompt = `Você é um especialista em finanças pessoais brasileiras.
Classifique cada transação bancária abaixo usando APENAS uma das categorias fornecidas na lista (respeitando "expense" para despesas e "income" para receitas).
Também sugira um nome limpo e curto em português para o estabelecimento (removendo códigos de maquininha como "PG *", "PAG*", "MP*", números de filial, etc.).

Categorias disponíveis:
${JSON.stringify(wsCategories, null, 2)}

Transações para classificar:
${JSON.stringify(
  pending.map((t) => ({
    id: t.id,
    type: t.type,
    rawDescription: t.rawDescription,
    amountReais: (t.amountCents / 100).toFixed(2),
  })),
  null,
  2
)}

Responda SOMENTE com um array JSON válido no formato:
[{"id": "uuid-da-transacao", "categoryId": "uuid-da-categoria-ou-null", "cleanDescription": "Nome Limpo"}]`;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        temperature: 0.1,
      },
    });

    const rawText = response.text?.trim() ?? "[]";
    const parsed = JSON.parse(rawText) as GeminiBatchItem[];

    let categorizedByGemini = 0;

    if (Array.isArray(parsed)) {
      const pendingIds = new Set(pending.map((p) => p.id));

      for (const item of parsed) {
        if (!item?.id || !pendingIds.has(item.id)) continue;
        if (!item.categoryId || !validCategoryIds.has(item.categoryId)) continue;

        await db
          .update(transactions)
          .set({
            categoryId: item.categoryId,
            cleanDescription: item.cleanDescription?.trim() || undefined,
            categorizedBy: "gemini",
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(transactions.id, item.id),
              eq(transactions.workspaceId, workspaceId)
            )
          );

        categorizedByGemini += 1;
      }
    }

    return {
      categorizedByRules,
      categorizedByGemini,
      remainingUncategorized: Math.max(0, pending.length - categorizedByGemini),
      geminiConfigured: true,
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
