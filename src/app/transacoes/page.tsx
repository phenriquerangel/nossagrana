import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { bankAccounts, categories, transactions } from "@/db/schema";
import { requireWorkspaceContext } from "@/lib/workspace";
import { AppShell } from "@/components/app-shell";
import { TransactionsView } from "@/components/transactions-view";
import { MonthSelector } from "@/components/month-selector";
import { getCurrentYearMonth } from "@/lib/utils";

interface TransacoesPageProps {
  searchParams: Promise<{ month?: string }>;
}

export default async function TransacoesPage({
  searchParams,
}: TransacoesPageProps) {
  const { user, activeWorkspace } = await requireWorkspaceContext();
  const workspaceId = activeWorkspace?.workspaceId ?? "";
  const workspaceName = activeWorkspace?.workspaceName ?? "Meu Workspace";
  const params = await searchParams;
  const selectedMonth =
    params.month && /^\d{4}-\d{2}$/.test(params.month) ? params.month : null;

  const [allTxs, accountsList, categoriesList] = workspaceId
    ? await Promise.all([
        db
          .select()
          .from(transactions)
          .where(eq(transactions.workspaceId, workspaceId))
          .orderBy(desc(transactions.transactionDate), desc(transactions.createdAt)),
        db
          .select({
            id: bankAccounts.id,
            name: bankAccounts.name,
            type: bankAccounts.type,
          })
          .from(bankAccounts)
          .where(eq(bankAccounts.workspaceId, workspaceId)),
        db
          .select({
            id: categories.id,
            name: categories.name,
            color: categories.color,
            kind: categories.kind,
          })
          .from(categories)
          .where(eq(categories.workspaceId, workspaceId)),
      ])
    : [[], [], []];

  const txList = selectedMonth
    ? allTxs.filter((t) => t.billingMonth === selectedMonth)
    : allTxs;

  const currentMonth = getCurrentYearMonth();

  return (
    <AppShell
      userName={user.name}
      userEmail={user.email}
      workspaceName={workspaceName}
      workspaceId={workspaceId}
    >
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              Extrato Unificado
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              {txList.length} transação(ões){" "}
              {selectedMonth ? "no mês selecionado" : "no histórico completo"}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedMonth ? (
              <>
                <MonthSelector basePath="/transacoes" month={selectedMonth} />
                <Link
                  href="/transacoes"
                  className="rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  Ver todos
                </Link>
              </>
            ) : (
              <Link
                href={`/transacoes?month=${currentMonth}`}
                className="rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                Filtrar por mês
              </Link>
            )}
          </div>
        </div>

        <TransactionsView
          transactions={txList}
          accounts={accountsList}
          categories={categoriesList}
        />
      </div>
    </AppShell>
  );
}
