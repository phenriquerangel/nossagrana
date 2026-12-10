import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  bankAccounts,
  categories,
  creditCardBills,
  syncConnections,
  transactions,
} from "@/db/schema";
import type { BankSyncProvider, NormalizedTransaction } from "./types";
import { cleanMerchantDescription, parseInstallment } from "./ofx-parser";
import { applyWorkspaceRules } from "@/lib/ai/categorizer";

const BILL_PAYMENT_REGEX =
  /pag(amento)?\s*(de\s*)?fatura|fatura\s*cart(a|ã)o|pgto\s*fatura/i;

export interface SyncResult {
  accountsSynced: number;
  transactionsInserted: number;
  transactionsSkipped: number;
  transfersDetected: number;
  billPaymentsDetected: number;
}

/**
 * Calcula o billingMonth (YYYY-MM) de uma transação de cartão com base no dia de fechamento.
 */
export function computeBillingMonth(
  transactionDate: string,
  closingDay?: number | null
): string {
  const [yStr, mStr, dStr] = transactionDate.split("-");
  let year = Number(yStr);
  let month = Number(mStr);
  const day = Number(dStr);

  if (closingDay && day > closingDay) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }

  return `${year}-${String(month).padStart(2, "0")}`;
}

/**
 * Executa o pipeline completo de sincronização idempotente para um Workspace:
 * 1. Sincroniza contas
 * 2. Insere transações sem duplicar (dedup por workspaceId + provider + externalId)
 * 3. Detecta pagamentos de fatura e transferências internas entre contas do casal
 * 4. Atualiza/cria faturas de cartão de crédito
 */
export async function runProviderSync(
  workspaceId: string,
  userId: string,
  provider: BankSyncProvider
): Promise<SyncResult> {
  // 1. Garante registro de syncConnection
  const existingConn = await db
    .select()
    .from(syncConnections)
    .where(
      and(
        eq(syncConnections.workspaceId, workspaceId),
        eq(syncConnections.provider, provider.providerName)
      )
    )
    .limit(1);

  let connectionId = existingConn[0]?.id;
  if (!connectionId) {
    const [created] = await db
      .insert(syncConnections)
      .values({
        workspaceId,
        provider: provider.providerName,
        institutionName:
          provider.providerName === "mock"
            ? "Sandbox Brasileiro (Mock)"
            : provider.providerName.toUpperCase(),
        status: "active",
        lastSyncedAt: new Date(),
      })
      .returning();
    connectionId = created.id;
  } else {
    await db
      .update(syncConnections)
      .set({ lastSyncedAt: new Date(), status: "active" })
      .where(eq(syncConnections.id, connectionId));
  }

  // 2. Sincroniza contas
  const normalizedAccounts = await provider.fetchAccounts();
  const accountIdMap = new Map<
    string,
    { id: string; type: string; closingDay: number | null; dueDay: number | null }
  >();

  for (const acc of normalizedAccounts) {
    const existing = await db
      .select()
      .from(bankAccounts)
      .where(
        and(
          eq(bankAccounts.workspaceId, workspaceId),
          eq(bankAccounts.externalId, acc.externalId)
        )
      )
      .limit(1);

    if (existing[0]) {
      const [updated] = await db
        .update(bankAccounts)
        .set({
          balanceCents: acc.balanceCents,
          creditLimitCents: acc.creditLimitCents ?? existing[0].creditLimitCents,
          closingDay: acc.closingDay ?? existing[0].closingDay,
          dueDay: acc.dueDay ?? existing[0].dueDay,
          updatedAt: new Date(),
        })
        .where(eq(bankAccounts.id, existing[0].id))
        .returning();

      accountIdMap.set(acc.externalId, {
        id: updated.id,
        type: updated.type,
        closingDay: updated.closingDay,
        dueDay: updated.dueDay,
      });
    } else {
      const [inserted] = await db
        .insert(bankAccounts)
        .values({
          workspaceId,
          connectionId,
          ownerUserId: userId,
          externalId: acc.externalId,
          name: acc.name,
          institutionName: acc.institutionName,
          type: acc.type,
          balanceCents: acc.balanceCents,
          creditLimitCents: acc.creditLimitCents ?? null,
          closingDay: acc.closingDay ?? null,
          dueDay: acc.dueDay ?? null,
        })
        .returning();

      accountIdMap.set(acc.externalId, {
        id: inserted.id,
        type: inserted.type,
        closingDay: inserted.closingDay,
        dueDay: inserted.dueDay,
      });
    }
  }

  // 3. Busca transações do provider e ingere com conciliação
  const normalizedTxs = await provider.fetchTransactions(
    normalizedAccounts.map((a) => a.externalId)
  );

  const ingestStats = await ingestNormalizedTransactions(
    workspaceId,
    provider.providerName,
    normalizedTxs,
    accountIdMap
  );

  return {
    accountsSynced: normalizedAccounts.length,
    ...ingestStats,
  };
}

/**
 * Ingestão reutilizável tanto para Open Finance/Mock quanto para importação OFX/CSV.
 */
export async function ingestNormalizedTransactions(
  workspaceId: string,
  providerName: string,
  normalizedTxs: NormalizedTransaction[],
  accountIdMap: Map<
    string,
    { id: string; type: string; closingDay: number | null; dueDay: number | null }
  >
): Promise<{
  transactionsInserted: number;
  transactionsSkipped: number;
  transfersDetected: number;
  billPaymentsDetected: number;
}> {
  // Carrega categorias do workspace para mapear sugestões iniciais
  const wsCategories = await db
    .select()
    .from(categories)
    .where(eq(categories.workspaceId, workspaceId));

  const categoryByName = new Map(
    wsCategories.map((c) => [c.name.toLowerCase(), c.id])
  );

  let transactionsInserted = 0;
  let transactionsSkipped = 0;
  let billPaymentsDetected = 0;

  // Cache local de faturas para evitar 1 query no Neon por transação
  const billIdCache = new Map<string, string>();
  const rowsToInsert: Array<typeof transactions.$inferInsert> = [];

  for (const tx of normalizedTxs) {
    const accInfo = accountIdMap.get(tx.accountExternalId);
    if (!accInfo) continue;

    // Detecta pagamento de fatura automaticamente
    let txType = tx.type;
    if (txType === "expense" && BILL_PAYMENT_REGEX.test(tx.rawDescription)) {
      txType = "bill_payment";
      billPaymentsDetected += 1;
    }

    const parsedInst =
      tx.installmentNumber && tx.installmentTotal
        ? {
            installmentNumber: tx.installmentNumber,
            installmentTotal: tx.installmentTotal,
          }
        : parseInstallment(tx.rawDescription);

    const billingMonth =
      tx.billingMonth ??
      (accInfo.type === "credit_card"
        ? computeBillingMonth(tx.transactionDate, accInfo.closingDay)
        : tx.transactionDate.slice(0, 7));

    // Garante fatura se for cartão de crédito (com cache em memória)
    let billId: string | null = null;
    if (accInfo.type === "credit_card") {
      const billKey = `${accInfo.id}|${billingMonth}`;
      billId = billIdCache.get(billKey) ?? null;
      if (!billId) {
        billId = await ensureCreditCardBill(
          workspaceId,
          accInfo.id,
          billingMonth,
          accInfo.closingDay ?? 25,
          accInfo.dueDay ?? 5
        );
        billIdCache.set(billKey, billId);
      }
    }

    const categoryId =
      txType === "bill_payment" || txType === "transfer"
        ? null
        : tx.suggestedCategoryName
          ? (categoryByName.get(tx.suggestedCategoryName.toLowerCase()) ?? null)
          : null;

    rowsToInsert.push({
      workspaceId,
      bankAccountId: accInfo.id,
      billId,
      categoryId,
      provider: providerName,
      externalId: tx.externalId,
      rawDescription: tx.rawDescription,
      cleanDescription:
        tx.cleanDescription || cleanMerchantDescription(tx.rawDescription),
      amountCents: Math.abs(tx.amountCents),
      type: txType,
      transactionDate: tx.transactionDate,
      billingMonth,
      installmentNumber: parsedInst.installmentNumber,
      installmentTotal: parsedInst.installmentTotal,
      status: tx.status ?? "posted",
      categorizedBy: categoryId ? "rule" : "none",
    });
  }

  // Batch Insert em lotes de 100 (reduz ~45s para ~1.5s no Neon sem chamadas extras na Pluggy)
  const CHUNK_SIZE = 100;
  for (let i = 0; i < rowsToInsert.length; i += CHUNK_SIZE) {
    const chunk = rowsToInsert.slice(i, i + CHUNK_SIZE);
    const inserted = await db
      .insert(transactions)
      .values(chunk)
      .onConflictDoNothing()
      .returning({ id: transactions.id });

    transactionsInserted += inserted.length;
    transactionsSkipped += chunk.length - inserted.length;
  }

  // Conciliação de transferências internas entre contas próprias do workspace (mesmo valor, janela ±2 dias)
  const transfersDetected = await reconcileInternalTransfers(workspaceId);

  // Aplica regras determinísticas aprendidas do workspace em transações novas
  await applyWorkspaceRules(workspaceId);

  // Recalcula totais das faturas de cartão
  await recalculateBillTotals(workspaceId);

  return {
    transactionsInserted,
    transactionsSkipped,
    transfersDetected,
    billPaymentsDetected,
  };
}

async function ensureCreditCardBill(
  workspaceId: string,
  bankAccountId: string,
  billingMonth: string,
  closingDay: number,
  dueDay: number
): Promise<string> {
  const existing = await db
    .select({ id: creditCardBills.id })
    .from(creditCardBills)
    .where(
      and(
        eq(creditCardBills.bankAccountId, bankAccountId),
        eq(creditCardBills.billingMonth, billingMonth)
      )
    )
    .limit(1);

  if (existing[0]) return existing[0].id;

  const [yStr, mStr] = billingMonth.split("-");
  const closingDate = `${yStr}-${mStr}-${String(Math.min(closingDay, 28)).padStart(2, "0")}`;
  const dueDate = `${yStr}-${mStr}-${String(Math.min(dueDay, 28)).padStart(2, "0")}`;

  const [created] = await db
    .insert(creditCardBills)
    .values({
      workspaceId,
      bankAccountId,
      billingMonth,
      closingDate,
      dueDate,
      totalCents: 0,
      status: "open",
    })
    .returning({ id: creditCardBills.id });

  return created.id;
}

/**
 * Pareia saídas e entradas de mesmo valor entre contas distintas do mesmo workspace
 * dentro de uma janela de ±2 dias e marca ambas como `transfer`.
 */
async function reconcileInternalTransfers(workspaceId: string): Promise<number> {
  const allTxs = await db
    .select()
    .from(transactions)
    .where(eq(transactions.workspaceId, workspaceId));

  const expenses = allTxs.filter((t) => t.type === "expense" && !t.linkedTransferId);
  const incomes = allTxs.filter((t) => t.type === "income" && !t.linkedTransferId);

  const usedIncomeIds = new Set<string>();
  let pairs = 0;

  for (const exp of expenses) {
    const expTime = new Date(exp.transactionDate).getTime();

    const match = incomes.find((inc) => {
      if (usedIncomeIds.has(inc.id)) return false;
      if (inc.bankAccountId === exp.bankAccountId) return false;
      if (inc.amountCents !== exp.amountCents) return false;
      const diffDays =
        Math.abs(new Date(inc.transactionDate).getTime() - expTime) /
        (1000 * 60 * 60 * 24);
      return diffDays <= 2;
    });

    if (match) {
      usedIncomeIds.add(match.id);
      pairs += 1;

      await Promise.all([
        db
          .update(transactions)
          .set({
            type: "transfer",
            categoryId: null,
            linkedTransferId: match.id,
            updatedAt: new Date(),
          })
          .where(eq(transactions.id, exp.id)),
        db
          .update(transactions)
          .set({
            type: "transfer",
            categoryId: null,
            linkedTransferId: exp.id,
            updatedAt: new Date(),
          })
          .where(eq(transactions.id, match.id)),
      ]);
    }
  }

  return pairs;
}

async function recalculateBillTotals(workspaceId: string): Promise<void> {
  const bills = await db
    .select()
    .from(creditCardBills)
    .where(eq(creditCardBills.workspaceId, workspaceId));

  const txs = await db
    .select()
    .from(transactions)
    .where(eq(transactions.workspaceId, workspaceId));

  for (const bill of bills) {
    const total = txs
      .filter((t) => t.billId === bill.id && t.type === "expense")
      .reduce((sum, t) => sum + t.amountCents, 0);

    await db
      .update(creditCardBills)
      .set({ totalCents: total })
      .where(eq(creditCardBills.id, bill.id));
  }
}
