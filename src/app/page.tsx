import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import {
  Wallet,
  CreditCard,
  TrendingUp,
  TrendingDown,
  ArrowRight,
  Landmark,
  Repeat,
} from "lucide-react";
import { db } from "@/db";
import { bankAccounts, categories, transactions } from "@/db/schema";
import { requireWorkspaceContext } from "@/lib/workspace";
import { getWorkspacePluggySummary } from "@/app/actions/integrations";
import { AppShell } from "@/components/app-shell";
import { MonthSelector } from "@/components/month-selector";
import { DashboardSyncButton } from "@/components/dashboard-sync-button";
import { DashboardCharts } from "@/components/dashboard-charts";
import { FinancialAssistant } from "@/components/financial-assistant";
import {
  addMonths,
  formatBRL,
  formatDateBR,
  formatYearMonth,
  getCurrentYearMonth,
} from "@/lib/utils";

interface DashboardPageProps {
  searchParams: Promise<{ month?: string }>;
}

export default async function DashboardPage({
  searchParams,
}: DashboardPageProps) {
  const { user, activeWorkspace } = await requireWorkspaceContext();

  const workspaceId = activeWorkspace?.workspaceId ?? "";
  const workspaceName = activeWorkspace?.workspaceName ?? "Meu Workspace";
  const currentMonth = getCurrentYearMonth();
  const params = await searchParams;
  const requestedMonth =
    params.month && /^\d{4}-\d{2}$/.test(params.month) ? params.month : null;

  const [accountsList, allWsTxs, wsCategories, pluggySummary] = workspaceId
    ? await Promise.all([
        db
          .select()
          .from(bankAccounts)
          .where(eq(bankAccounts.workspaceId, workspaceId)),
        db
          .select()
          .from(transactions)
          .where(eq(transactions.workspaceId, workspaceId))
          .orderBy(desc(transactions.transactionDate), desc(transactions.createdAt)),
        db
          .select()
          .from(categories)
          .where(eq(categories.workspaceId, workspaceId)),
        getWorkspacePluggySummary(workspaceId),
      ])
    : [[], [], [], { configured: false, clientIdHint: null, itemIds: [] }];

  // Se o usuário escolheu um mês na URL, respeita; senão prefere o mês atual ou o mais recente <= atual
  const hasCurrentMonthTxs = allWsTxs.some(
    (t) => t.billingMonth === currentMonth
  );
  const latestPastOrCurrent = allWsTxs
    .map((t) => t.billingMonth)
    .filter((m) => m <= currentMonth)
    .sort()
    .at(-1);

  const displayMonth =
    requestedMonth ??
    (hasCurrentMonthTxs ? currentMonth : (latestPastOrCurrent ?? currentMonth));

  const monthTxs = allWsTxs.filter((t) => t.billingMonth === displayMonth);

  const categoryMap = new Map(wsCategories.map((c) => [c.id, c]));
  const accountMap = new Map(accountsList.map((a) => [a.id, a]));

  const checkingAccounts = accountsList.filter((a) => a.type !== "credit_card");
  const cardAccounts = accountsList.filter((a) => a.type === "credit_card");

  const totalCheckingCents = checkingAccounts.reduce(
    (sum, a) => sum + a.balanceCents,
    0
  );

  // Receitas e Despesas reais do mês (exclui transferências internas e pagamento de fatura!)
  const monthIncomeCents = monthTxs
    .filter((t) => t.type === "income")
    .reduce((sum, t) => sum + t.amountCents, 0);

  const monthExpenseCents = monthTxs
    .filter((t) => t.type === "expense")
    .reduce((sum, t) => sum + t.amountCents, 0);

  const cardAccountIds = new Set(cardAccounts.map((c) => c.id));
  const monthCardsCents = monthTxs
    .filter((t) => t.type === "expense" && cardAccountIds.has(t.bankAccountId))
    .reduce((sum, t) => sum + t.amountCents, 0);

  // Gráfico 1: Gastos por Categoria no mês selecionado
  const catTotals = new Map<string, number>();
  for (const tx of monthTxs) {
    if (tx.type !== "expense") continue;
    const key = tx.categoryId ?? "uncategorized";
    catTotals.set(key, (catTotals.get(key) ?? 0) + tx.amountCents);
  }

  const categorySpend = Array.from(catTotals.entries())
    .map(([key, totalCents]) => {
      const cat = key === "uncategorized" ? null : categoryMap.get(key);
      return {
        categoryId: key,
        name: cat?.name ?? "Sem categoria",
        color: cat?.color ?? "#71717a",
        totalCents,
        pct:
          monthExpenseCents > 0
            ? Math.round((totalCents / monthExpenseCents) * 100)
            : 0,
      };
    })
    .sort((a, b) => b.totalCents - a.totalCents);

  // Gráfico 2: Evolução dos últimos 6 meses até displayMonth
  const monthlyTrend = Array.from({ length: 6 }, (_, i) => {
    const ym = addMonths(displayMonth, i - 5);
    let incomeCents = 0;
    let expenseCents = 0;
    for (const tx of allWsTxs) {
      if (tx.billingMonth !== ym) continue;
      if (tx.type === "income") incomeCents += tx.amountCents;
      if (tx.type === "expense") expenseCents += tx.amountCents;
    }
    return {
      month: ym,
      incomeCents,
      expenseCents,
      isCurrent: ym === displayMonth,
    };
  });

  const hasMockData = accountsList.some((a) =>
    a.externalId?.startsWith("mock-")
  );

  const recentTxs = monthTxs.slice(0, 8);

  return (
    <AppShell
      userName={user.name}
      userEmail={user.email}
      workspaceName={workspaceName}
      workspaceId={workspaceId}
    >
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              Olá, {user.name.split(" ")[0]} 👋
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Resumo consolidado de{" "}
              <span className="font-medium text-zinc-900 dark:text-zinc-200">
                {formatYearMonth(displayMonth)}
              </span>{" "}
              • {workspaceName}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <MonthSelector basePath="/" month={displayMonth} />
            <DashboardSyncButton
              pluggyConfigured={pluggySummary.configured}
              hasMockData={hasMockData}
            />
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400">
              <span className="text-xs font-medium uppercase tracking-wider">
                Saldo em Contas
              </span>
              <Wallet className="h-4 w-4 text-emerald-500" />
            </div>
            <p className="mt-3 text-2xl font-bold tracking-tight">
              {formatBRL(totalCheckingCents)}
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {checkingAccounts.length} conta(s) corrente/dinheiro
            </p>
          </div>

          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400">
              <span className="text-xs font-medium uppercase tracking-wider">
                Faturas do Mês
              </span>
              <CreditCard className="h-4 w-4 text-violet-500" />
            </div>
            <p className="mt-3 text-2xl font-bold tracking-tight">
              {formatBRL(monthCardsCents)}
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {cardAccounts.length} cartão(ões) • regime de caixa
            </p>
          </div>

          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400">
              <span className="text-xs font-medium uppercase tracking-wider">
                Receitas
              </span>
              <TrendingUp className="h-4 w-4 text-emerald-500" />
            </div>
            <p className="mt-3 text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">
              {formatBRL(monthIncomeCents)}
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Entradas reais no mês
            </p>
          </div>

          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400">
              <span className="text-xs font-medium uppercase tracking-wider">
                Despesas Reais
              </span>
              <TrendingDown className="h-4 w-4 text-rose-500" />
            </div>
            <p className="mt-3 text-2xl font-bold tracking-tight text-rose-600 dark:text-rose-400">
              {formatBRL(monthExpenseCents)}
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Sem contar transf. e pgto. fatura
            </p>
          </div>
        </div>

        {/* Gráficos: Categorias + Evolução 6 Meses */}
        <DashboardCharts
          categorySpend={categorySpend}
          monthlyTrend={monthlyTrend}
          displayMonth={displayMonth}
        />

        {/* Assistente Financeiro com Gemini */}
        <FinancialAssistant />

        {/* Contas/Cartões + Últimas Transações */}
        <div className="grid gap-6 lg:grid-cols-5">
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm lg:col-span-2 dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Contas & Cartões</h2>
              <Link
                href="/cartoes"
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 hover:underline dark:text-emerald-400"
              >
                Ver faturas
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>

            {accountsList.length === 0 ? (
              <p className="mt-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Nenhuma conta conectada ainda.
              </p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {accountsList.map((acc) => {
                  const isCard = acc.type === "credit_card";
                  const cardSpent = isCard
                    ? monthTxs
                        .filter(
                          (t) =>
                            t.bankAccountId === acc.id && t.type === "expense"
                        )
                        .reduce((s, t) => s + t.amountCents, 0)
                    : acc.balanceCents;

                  return (
                    <div
                      key={acc.id}
                      className="flex items-center justify-between rounded-xl border border-zinc-100 bg-zinc-50/70 px-3.5 py-3 dark:border-zinc-800/70 dark:bg-zinc-950/60"
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                            isCard
                              ? "bg-violet-500/10 text-violet-600 dark:text-violet-400"
                              : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                          }`}
                        >
                          {isCard ? (
                            <CreditCard className="h-4 w-4" />
                          ) : (
                            <Landmark className="h-4 w-4" />
                          )}
                        </div>
                        <div>
                          <p className="text-sm font-medium">{acc.name}</p>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            {acc.institutionName} •{" "}
                            {isCard ? "Cartão de crédito" : "Conta"}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-semibold">
                          {formatBRL(cardSpent)}
                        </p>
                        {isCard && acc.creditLimitCents && (
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            Limite {formatBRL(acc.creditLimitCents)}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm lg:col-span-3 dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">
                Últimas Transações ({formatYearMonth(displayMonth)})
              </h2>
              <Link
                href={`/transacoes?month=${displayMonth}`}
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 hover:underline dark:text-emerald-400"
              >
                Ver extrato do mês
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>

            {recentTxs.length === 0 ? (
              <p className="mt-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Sem movimentações neste mês. Use as setas acima para navegar por
                outros meses.
              </p>
            ) : (
              <div className="mt-4 divide-y divide-zinc-100 dark:divide-zinc-800/70">
                {recentTxs.map((tx) => {
                  const cat = tx.categoryId
                    ? categoryMap.get(tx.categoryId)
                    : null;
                  const acc = accountMap.get(tx.bankAccountId);
                  const isIgnored =
                    tx.type === "transfer" || tx.type === "bill_payment";

                  return (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="truncate text-sm font-medium">
                            {tx.cleanDescription}
                          </p>
                          {tx.installmentNumber && tx.installmentTotal && (
                            <span className="shrink-0 rounded-md bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-violet-600 dark:text-violet-400">
                              {tx.installmentNumber}/{tx.installmentTotal}
                            </span>
                          )}
                          {isIgnored && (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                              <Repeat className="h-2.5 w-2.5" />
                              {tx.type === "bill_payment"
                                ? "Pgto. Fatura"
                                : "Transferência"}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                          {formatDateBR(tx.transactionDate)} •{" "}
                          {acc?.name ?? "Conta"}
                          {cat ? ` • ${cat.name}` : ""}
                        </p>
                      </div>

                      <p
                        className={`shrink-0 text-sm font-semibold ${
                          isIgnored
                            ? "text-zinc-400 line-through"
                            : tx.type === "income"
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-zinc-900 dark:text-zinc-100"
                        }`}
                      >
                        {tx.type === "income"
                          ? "+"
                          : tx.type === "expense"
                            ? "-"
                            : ""}
                        {formatBRL(tx.amountCents)}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
