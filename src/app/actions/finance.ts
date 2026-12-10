"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { bankAccounts, syncConnections, transactions } from "@/db/schema";
import { requireWorkspaceContext } from "@/lib/workspace";
import { MockBankProvider } from "@/lib/sync/mock-provider";
import {
  computeBillingMonth,
  ingestNormalizedTransactions,
  runProviderSync,
} from "@/lib/sync/engine";
import { parseCsvContent, parseOfxContent } from "@/lib/sync/ofx-parser";
import { addMonths } from "@/lib/utils";

function revalidateFinanceViews() {
  revalidatePath("/");
  revalidatePath("/transacoes");
  revalidatePath("/cartoes");
}

/**
 * Executa sincronização com o provider Mock brasileiro (idempotente — pode clicar várias vezes sem duplicar).
 */
export async function syncMockDataAction() {
  const { user, activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  const provider = new MockBankProvider();
  const result = await runProviderSync(
    activeWorkspace.workspaceId,
    user.id,
    provider
  );

  revalidateFinanceViews();
  return { ok: true, result };
}

/**
 * Remove contas, conexões e transações geradas pelo Mock (para limpar antes de conectar o Meu Pluggy).
 */
export async function clearMockDataAction() {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  const wsId = activeWorkspace.workspaceId;

  await db
    .delete(transactions)
    .where(
      and(eq(transactions.workspaceId, wsId), eq(transactions.provider, "mock"))
    );

  const mockConns = await db
    .select({ id: syncConnections.id })
    .from(syncConnections)
    .where(
      and(
        eq(syncConnections.workspaceId, wsId),
        eq(syncConnections.provider, "mock")
      )
    );

  for (const conn of mockConns) {
    await db
      .delete(bankAccounts)
      .where(
        and(
          eq(bankAccounts.workspaceId, wsId),
          eq(bankAccounts.connectionId, conn.id)
        )
      );
    await db
      .delete(syncConnections)
      .where(eq(syncConnections.id, conn.id));
  }

  revalidateFinanceViews();
  return { ok: true };
}

const manualTxSchema = z.object({
  bankAccountId: z.string().uuid(),
  description: z.string().min(2).max(160),
  amountReais: z.coerce.number().positive(),
  type: z.enum(["expense", "income"]),
  transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  categoryId: z.string().uuid().optional().or(z.literal("")),
  installmentTotal: z.coerce.number().int().min(1).max(48).default(1),
});

/**
 * Cria lançamento manual (ex: dinheiro vivo ou despesa extra), com suporte a parcelas no regime de caixa.
 */
export async function createManualTransactionAction(formData: FormData) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  const parsed = manualTxSchema.safeParse({
    bankAccountId: formData.get("bankAccountId"),
    description: formData.get("description"),
    amountReais: formData.get("amountReais"),
    type: formData.get("type"),
    transactionDate: formData.get("transactionDate"),
    categoryId: formData.get("categoryId") || "",
    installmentTotal: formData.get("installmentTotal") || 1,
  });

  if (!parsed.success) {
    return { ok: false, error: "Verifique os campos preenchidos." };
  }

  const {
    bankAccountId,
    description,
    amountReais,
    type,
    transactionDate,
    categoryId,
    installmentTotal,
  } = parsed.data;

  // Confirma que a conta pertence ao workspace ativo (isolamento multi-workspace)
  const [account] = await db
    .select()
    .from(bankAccounts)
    .where(
      and(
        eq(bankAccounts.id, bankAccountId),
        eq(bankAccounts.workspaceId, activeWorkspace.workspaceId)
      )
    )
    .limit(1);

  if (!account) {
    return { ok: false, error: "Conta não encontrada neste workspace." };
  }

  const totalCents = Math.round(amountReais * 100);
  const installmentCents = Math.round(totalCents / installmentTotal);
  const baseBillingMonth =
    account.type === "credit_card"
      ? computeBillingMonth(transactionDate, account.closingDay)
      : transactionDate.slice(0, 7);

  // Insere a parcela 1 (ou compra à vista) no banco; parcelas futuras aparecem na projeção automaticamente
  await db.insert(transactions).values({
    workspaceId: activeWorkspace.workspaceId,
    bankAccountId: account.id,
    categoryId: categoryId || null,
    provider: "manual",
    rawDescription:
      installmentTotal > 1 ? `${description} 1/${installmentTotal}` : description,
    cleanDescription: description,
    amountCents: installmentCents,
    type,
    transactionDate,
    billingMonth: baseBillingMonth,
    installmentNumber: installmentTotal > 1 ? 1 : null,
    installmentTotal: installmentTotal > 1 ? installmentTotal : null,
    status: "posted",
    categorizedBy: categoryId ? "manual" : "none",
  });

  // Atualiza saldo em contas correntes/dinheiro
  if (account.type !== "credit_card") {
    const delta = type === "income" ? totalCents : -totalCents;
    await db
      .update(bankAccounts)
      .set({
        balanceCents: account.balanceCents + delta,
        updatedAt: new Date(),
      })
      .where(eq(bankAccounts.id, account.id));
  }

  revalidateFinanceViews();
  return { ok: true };
}

/**
 * Atualiza a categoria de uma transação inline (garantindo isolamento por workspaceId).
 */
export async function updateTransactionCategoryAction(
  transactionId: string,
  categoryId: string | null
) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  await db
    .update(transactions)
    .set({
      categoryId: categoryId || null,
      categorizedBy: categoryId ? "manual" : "none",
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(transactions.id, transactionId),
        eq(transactions.workspaceId, activeWorkspace.workspaceId)
      )
    );

  revalidateFinanceViews();
  return { ok: true };
}

/**
 * Importa arquivo OFX ou CSV para uma conta existente do workspace.
 */
export async function importOfxCsvAction(formData: FormData) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  const bankAccountId = String(formData.get("bankAccountId") ?? "");
  const file = formData.get("file");

  if (!bankAccountId || !(file instanceof File)) {
    return { ok: false, error: "Selecione a conta e o arquivo OFX ou CSV." };
  }

  const [account] = await db
    .select()
    .from(bankAccounts)
    .where(
      and(
        eq(bankAccounts.id, bankAccountId),
        eq(bankAccounts.workspaceId, activeWorkspace.workspaceId)
      )
    )
    .limit(1);

  if (!account) {
    return { ok: false, error: "Conta não encontrada neste workspace." };
  }

  const text = await file.text();
  const isOfx =
    file.name.toLowerCase().endsWith(".ofx") ||
    text.includes("<OFX>") ||
    text.includes("<STMTTRN>");

  const accountKey = account.externalId || account.id;
  const parsedTxs = isOfx
    ? parseOfxContent(text, accountKey)
    : parseCsvContent(text, accountKey);

  if (parsedTxs.length === 0) {
    return {
      ok: false,
      error:
        "Nenhuma transação reconhecida no arquivo. Verifique se é um OFX ou CSV válido.",
    };
  }

  const accountIdMap = new Map([
    [
      accountKey,
      {
        id: account.id,
        type: account.type,
        closingDay: account.closingDay,
        dueDay: account.dueDay,
      },
    ],
  ]);

  const result = await ingestNormalizedTransactions(
    activeWorkspace.workspaceId,
    isOfx ? "ofx" : "csv",
    parsedTxs,
    accountIdMap
  );

  revalidateFinanceViews();
  return { ok: true, result };
}

/**
 * Helper puro para projetar faturas futuras (próximos N meses) a partir de compras parceladas ativas.
 */
export async function getCardForecastMonths(
  currentMonth: string,
  monthsAhead = 6
): Promise<string[]> {
  return Array.from({ length: monthsAhead }, (_, idx) =>
    addMonths(currentMonth, idx)
  );
}
