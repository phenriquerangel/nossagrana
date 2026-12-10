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

// Cascata com os modelos reais disponíveis na API (gemini-4-hydrogen primeiro!)
const GEMINI_MODEL_FALLBACK = [
  "gemini-4-hydrogen",
  "gemini-flash-lite-latest",
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemma-4-26b-a4b-it",
] as const;

// Dicionário inteligente BR (custo zero, 0ms) para resolver a maior parte do extrato antes de chamar o Gemini
const BR_MERCHANT_DICTIONARY: Array<{ categoryName: string; pattern: RegExp }> = [
  {
    categoryName: "Alimentação",
    pattern:
      /\b(ifood|ifd\*|rappi|uber\s*eats|mcdonalds|mc\s*donalds|burger\s*king|outback|madero|starbucks|padaria|panificadora|restaurante|lanchonete|pizzaria|churrascaria|cafe|cafeteria|doceria|sorveteria|acai|açaí|bar\s+do|bistro|bistrô|sushi|poke|habibs|coco\s*bambu|kfc|subway|dominos)\b/i,
  },
  {
    categoryName: "Mercado",
    pattern:
      /\b(supermercado|hipermercado|mercado|carrefour|pao\s*de\s*acucar|pão\s*de\s*açúcar|assai|assaí|atacadao|atacadão|extra\s+hiper|sam'?s\s*club|zaffari|angeloni|mundial|guanabara|hortifruti|oba\s*hortifruti|st\s*marche|oxxo|minuto\s*pao|dia\s*super|sacolao|sacolão|acougue|açougue|emporio|empório)\b/i,
  },
  {
    categoryName: "Transporte",
    pattern:
      /\b(uber|99app|99\s*pop|99\s*taxi|cabify|indriver|posto\s|shell\s*box|ipiranga|petrobras|br\s*distribuidora|combustivel|combustível|estacionamento|estapar|sem\s*parar|veloe|conectcar|taggy|pedagio|pedágio|azul\s*seguros|porto\s*seguro|oficina|mecanica|mecânica|pneu|lava\s*rapido|metro|metrô|bilhete\s*unico)\b/i,
  },
  {
    categoryName: "Saúde",
    pattern:
      /\b(drogasil|droga\s*raia|drogaria|farmacia|farmácia|pacheco|panvel|pague\s*menos|ultrafarma|sao\s*paulo\s*drog|venancio|hospital|clinica|clínica|laboratorio|laboratório|fleury|dasa|lavoisier|delboni|dentista|odonto|medico|médico|psicolog|fisioterap|unimed|amil|sulamerica|bradesco\s*saude|smart\s*fit|smartfit|bluefit|bodytech|wellhub|gympass|totalpass|academia)\b/i,
  },
  {
    categoryName: "Assinaturas",
    pattern:
      /\b(netflix|spotify|disney|hbo|max\.com|prime\s*video|amazon\s*prime|globoplay|apple\.com\/bill|icloud|google\s*one|youtube\s*premium|chatgpt|openai|claude|anthropic|cursor|github|vercel|aws|amazon\s*web|microsoft\s*365|adobe|canva|notion|meli\+|meli\s*mais|vivo\s*fibra|claro|tim\s*s\.a|oi\s*fibra|sky|starlink)\b/i,
  },
  {
    categoryName: "Moradia",
    pattern:
      /\b(condominio|condomínio|aluguel|quintoandar|quinto\s*andar|imobiliaria|imobiliária|enel|cemig|copel|cpfl|light\s*serv|eletropaulo|sabesp|cedae|sanepar|comgas|comgás|naturgy|iptu|leroy\s*merlin|telhanorte|cec\s|tok\s*stok|mobly|madeiramadeira|camicado|casa\s*video)\b/i,
  },
  {
    categoryName: "Lazer",
    pattern:
      /\b(cinemark|kinoplex|uci\s*cinema|ingresso\.com|sympla|eventim|ticketmaster|latam|gol\s*linhas|azul\s*linhas|airbnb|booking\.com|decolar|hoteis\.com|hotel|pousada|resort|parque|teatro|show|steam|playstation|xbox|nintendo|riot\s*games|petz|cobasi)\b/i,
  },
  {
    categoryName: "Compras",
    pattern:
      /\b(mercadolivre|mercado\s*livre|melicidade|amazon\s*br|amazon\.com|shopee|shein|aliexpress|magalu|magazine\s*luiza|casas\s*bahia|fast\s*shop|kabum|pichau|kalunga|zara|renner|riachuelo|c&a|hering|centauro|decathlon|nike|adidas|sephora|boticario|boticário|natura|granado|arezzo|schutz|farm\s*rio|animale|vivara|apple\s*store|samsung)\b/i,
  },
];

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
    .replace(/\b\d{1,2}\s*\/\s*\d{1,2}\b/g, "")
    .replace(/\b\d{4,}\b/g, "")
    .replace(/[^a-zà-ú0-9\s*]/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);

  return `${type}::${normalized || rawDescription.toLowerCase().slice(0, 40)}`;
}

/**
 * Camada 1 (Regras personalizadas) + Camada 2 (Dicionário Inteligente BR local — 0ms, custo zero).
 */
export async function applyWorkspaceRules(
  workspaceId: string
): Promise<number> {
  const [rules, wsCategories, uncategorized] = await Promise.all([
    db
      .select()
      .from(categorizationRules)
      .where(eq(categorizationRules.workspaceId, workspaceId))
      .orderBy(asc(categorizationRules.priority)),
    db
      .select({
        id: categories.id,
        name: categories.name,
        kind: categories.kind,
      })
      .from(categories)
      .where(eq(categories.workspaceId, workspaceId)),
    db
      .select({
        id: transactions.id,
        type: transactions.type,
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

  if (uncategorized.length === 0) return 0;

  const catIdByName = new Map(
    wsCategories.map((c) => [c.name.toLowerCase(), c.id])
  );

  // Agrupa IDs por (categoryId + cleanNameOverride) para fazer 1 único UPDATE por grupo no Neon
  const updatesMap = new Map<
    string,
    { categoryId: string; cleanNameOverride: string | null; ids: string[] }
  >();
  let matchedCount = 0;

  for (const tx of uncategorized) {
    let matchedCatId: string | null = null;
    let cleanOverride: string | null = null;

    // 1. Regras personalizadas do usuário têm prioridade máxima
    const userRule = rules.find((r) =>
      matchesRule(
        tx.rawDescription,
        tx.cleanDescription,
        r.matchPattern,
        r.matchType
      )
    );
    if (userRule) {
      matchedCatId = userRule.categoryId;
      cleanOverride = userRule.cleanNameOverride;
    } else if (tx.type === "expense") {
      // 2. Dicionário Inteligente BR local (custo zero!)
      const dictRule = BR_MERCHANT_DICTIONARY.find(
        (d) => d.pattern.test(tx.rawDescription) || d.pattern.test(tx.cleanDescription)
      );
      if (dictRule) {
        matchedCatId = catIdByName.get(dictRule.categoryName.toLowerCase()) ?? null;
      }
    }

    if (!matchedCatId) continue;

    const bucketKey = `${matchedCatId}|${cleanOverride ?? ""}`;
    const existing = updatesMap.get(bucketKey);
    if (existing) {
      existing.ids.push(tx.id);
    } else {
      updatesMap.set(bucketKey, {
        categoryId: matchedCatId,
        cleanNameOverride: cleanOverride,
        ids: [tx.id],
      });
    }
    matchedCount += 1;
  }

  for (const bucket of updatesMap.values()) {
    // Atualiza em chunks de 200 IDs para manter o SQL leve no Neon
    for (let i = 0; i < bucket.ids.length; i += 200) {
      const chunk = bucket.ids.slice(i, i + 200);
      await db
        .update(transactions)
        .set({
          categoryId: bucket.categoryId,
          ...(bucket.cleanNameOverride
            ? { cleanDescription: bucket.cleanNameOverride }
            : {}),
          categorizedBy: "rule",
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(transactions.workspaceId, workspaceId),
            inArray(transactions.id, chunk)
          )
        );
    }
  }

  return matchedCount;
}

interface GeminiGroupItem {
  k: string;
  c: string | null;
  n?: string;
}

async function callGeminiWithFallback(
  apiKey: string,
  prompt: string
): Promise<{ text: string; modelUsed: string }> {
  const ai = new GoogleGenAI({ apiKey });
  let lastError: unknown = null;

  for (const model of GEMINI_MODEL_FALLBACK) {
    try {
      const isGemma = model.startsWith("gemma-");
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: isGemma
          ? { temperature: 0.1 }
          : {
              responseMimeType: "application/json",
              temperature: 0.1,
            },
      });
      const cleaned = (response.text?.trim() ?? "[]")
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();
      return { text: cleaned, modelUsed: model };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRetryable =
        msg.includes("503") ||
        msg.includes("429") ||
        msg.includes("404") ||
        msg.includes("UNAVAILABLE") ||
        msg.includes("NOT_FOUND") ||
        msg.includes("RESOURCE_EXHAUSTED");

      if (!isRetryable) throw err;
    }
  }

  throw lastError ?? new Error("Nenhum modelo Gemini disponível no momento.");
}

/**
 * Pipeline Híbrido completo:
 * 1. Regras do usuário + Dicionário Inteligente BR local (0ms, R$ 0)
 * 2. Google Gemini (gemini-3.8-flash) agrupado por estabelecimento único (até 120 grupos/chamada)
 */
export async function runAutoCategorization(
  workspaceId: string
): Promise<AutoCategorizeResult> {
  const categorizedByRules = await applyWorkspaceRules(workspaceId);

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

  // Ordena grupos pelos mais frequentes primeiro (classifica o máximo de transações por chamada!)
  const groupEntries = Array.from(groupsMap.values())
    .sort((a, b) => b.txIds.length - a.txIds.length)
    .slice(0, 120);

  const wsCategories = await db
    .select({
      id: categories.id,
      name: categories.name,
      kind: categories.kind,
    })
    .from(categories)
    .where(eq(categories.workspaceId, workspaceId));

  const validCategoryIds = new Set(wsCategories.map((c) => c.id));

  const compactItems = groupEntries.map((g, idx) => ({
    k: `g${idx}`,
    t: g.type,
    d: g.sample,
  }));

  const prompt = `Classifique cada estabelecimento bancário brasileiro em UMA categoria da lista (respeitando kind="expense" para t="expense" e kind="income" para t="income") e limpe o nome do estabelecimento (remova códigos de maquininha como PG*, MP*, EC*, números de filial).

Categorias: ${JSON.stringify(wsCategories)}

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
