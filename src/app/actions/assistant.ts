"use server";

import { GoogleGenAI } from "@google/genai";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { bankAccounts, categories, transactions } from "@/db/schema";
import { requireWorkspaceContext } from "@/lib/workspace";
import { resolveGeminiApiKey } from "@/lib/ai/categorizer";
import { addMonths, getCurrentYearMonth } from "@/lib/utils";

const ASSISTANT_MODELS = [
  "gemini-4-hydrogen",
  "gemini-flash-lite-latest",
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemma-4-26b-a4b-it",
] as const;

export async function askFinancialAssistantAction(question: string) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  const cleanQuestion = question.trim();
  if (cleanQuestion.length < 3) {
    return { ok: false, error: "Digite uma pergunta um pouco mais completa." };
  }

  const wsId = activeWorkspace.workspaceId;
  const apiKey = await resolveGeminiApiKey(wsId);
  if (!apiKey) {
    return {
      ok: false,
      error:
        "Configure sua chave do Google Gemini na aba Orçamentos para usar o Assistente Financeiro.",
    };
  }

  const [wsAccounts, wsCategories, wsTxs] = await Promise.all([
    db.select().from(bankAccounts).where(eq(bankAccounts.workspaceId, wsId)),
    db.select().from(categories).where(eq(categories.workspaceId, wsId)),
    db.select().from(transactions).where(eq(transactions.workspaceId, wsId)),
  ]);

  const catName = new Map(wsCategories.map((c) => [c.id, c.name]));
  const currentMonth = getCurrentYearMonth();
  const minMonth = addMonths(currentMonth, -5);

  // Resumo por mês (últimos 6 meses + meses futuros com parcelas)
  const monthlySummary = new Map<
    string,
    { income: number; expense: number; byCategory: Record<string, number> }
  >();

  // Top estabelecimentos (últimos 6 meses)
  const merchantTotals = new Map<
    string,
    { count: number; totalReais: number; category: string }
  >();

  for (const tx of wsTxs) {
    if (tx.type !== "expense" && tx.type !== "income") continue;
    if (tx.billingMonth < minMonth) continue;

    const reais = Number((tx.amountCents / 100).toFixed(2));
    const entry = monthlySummary.get(tx.billingMonth) ?? {
      income: 0,
      expense: 0,
      byCategory: {},
    };

    if (tx.type === "income") {
      entry.income = Number((entry.income + reais).toFixed(2));
    } else {
      entry.expense = Number((entry.expense + reais).toFixed(2));
      const cName = tx.categoryId
        ? (catName.get(tx.categoryId) ?? "Sem categoria")
        : "Sem categoria";
      entry.byCategory[cName] = Number(
        ((entry.byCategory[cName] ?? 0) + reais).toFixed(2)
      );

      if (tx.billingMonth <= currentMonth) {
        const mKey = tx.cleanDescription.slice(0, 40);
        const mEntry = merchantTotals.get(mKey) ?? {
          count: 0,
          totalReais: 0,
          category: cName,
        };
        mEntry.count += 1;
        mEntry.totalReais = Number((mEntry.totalReais + reais).toFixed(2));
        merchantTotals.set(mKey, mEntry);
      }
    }

    monthlySummary.set(tx.billingMonth, entry);
  }

  const topMerchants = Array.from(merchantTotals.entries())
    .map(([merchant, stats]) => ({ merchant, ...stats }))
    .sort((a, b) => b.totalReais - a.totalReais)
    .slice(0, 35);

  const recurringCandidates = Array.from(merchantTotals.entries())
    .filter(([, stats]) => stats.count >= 2)
    .map(([merchant, stats]) => ({
      merchant,
      occurrences: stats.count,
      avgReais: Number((stats.totalReais / stats.count).toFixed(2)),
      category: stats.category,
    }))
    .sort((a, b) => b.occurrences - a.occurrences)
    .slice(0, 20);

  const contextPayload = {
    mesAtual: currentMonth,
    contas: wsAccounts.map((a) => ({
      nome: a.name,
      banco: a.institutionName,
      tipo: a.type,
      saldoReais: Number((a.balanceCents / 100).toFixed(2)),
      limiteReais: a.creditLimitCents
        ? Number((a.creditLimitCents / 100).toFixed(2))
        : null,
    })),
    resumoPorMes: Object.fromEntries(
      Array.from(monthlySummary.entries()).sort(([a], [b]) => a.localeCompare(b))
    ),
    topEstabelecimentosUltimos6Meses: topMerchants,
    possiveisRecorrentes: recurringCandidates,
  };

  const prompt = `Você é o assistente financeiro pessoal do app NossaGrana.
Responda à pergunta do usuário em português do Brasil, de forma objetiva, amigável e com valores exatos em R$ baseados APENAS nos dados reais abaixo (não invente números). Use bullet points curtos quando ajudar a ler rápido.

Dados reais do Workspace:
${JSON.stringify(contextPayload)}

Pergunta do usuário:
"${cleanQuestion}"`;

  const ai = new GoogleGenAI({ apiKey });
  let lastError: unknown = null;

  for (const model of ASSISTANT_MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: { temperature: 0.2 },
      });
      const answer = response.text?.trim();
      if (answer) {
        return { ok: true, answer, modelUsed: model };
      }
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const retryable =
        msg.includes("503") ||
        msg.includes("429") ||
        msg.includes("404") ||
        msg.includes("UNAVAILABLE") ||
        msg.includes("RESOURCE_EXHAUSTED");
      if (!retryable) break;
    }
  }

  return {
    ok: false,
    error:
      lastError instanceof Error
        ? lastError.message
        : "Não foi possível consultar o Gemini agora. Tente novamente.",
  };
}
