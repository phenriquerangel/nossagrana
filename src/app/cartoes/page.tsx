import { and, eq } from "drizzle-orm";
import { CreditCard, CalendarClock, Layers } from "lucide-react";
import { db } from "@/db";
import { bankAccounts, transactions } from "@/db/schema";
import { requireWorkspaceContext } from "@/lib/workspace";
import { AppShell } from "@/components/app-shell";
import {
  addMonths,
  formatBRL,
  formatYearMonth,
  getCurrentYearMonth,
} from "@/lib/utils";

export default async function CartoesPage() {
  const { user, activeWorkspace } = await requireWorkspaceContext();
  const workspaceId = activeWorkspace?.workspaceId ?? "";
  const workspaceName = activeWorkspace?.workspaceName ?? "Meu Workspace";
  const currentMonth = getCurrentYearMonth();

  const [cards, wsTxs] = workspaceId
    ? await Promise.all([
        db
          .select()
          .from(bankAccounts)
          .where(
            and(
              eq(bankAccounts.workspaceId, workspaceId),
              eq(bankAccounts.type, "credit_card")
            )
          ),
        db
          .select()
          .from(transactions)
          .where(
            and(
              eq(transactions.workspaceId, workspaceId),
              eq(transactions.type, "expense")
            )
          ),
      ])
    : [[], []];

  const cardMap = new Map(cards.map((c) => [c.id, c]));
  const cardTxs = wsTxs.filter((t) => cardMap.has(t.bankAccountId));

  // Prefere o mês atual; se vazio, pega o mês mais recente <= mês atual (evitando pular para parcelas futuras em 2027)
  const pastOrCurrentMonths = cardTxs
    .map((t) => t.billingMonth)
    .filter((m) => m <= currentMonth)
    .sort();
  const displayMonth = cardTxs.some((t) => t.billingMonth === currentMonth)
    ? currentMonth
    : (pastOrCurrentMonths.at(-1) ?? currentMonth);

  // Compras parceladas ativas no mês exibido
  const activeInstallments = cardTxs.filter(
    (t) =>
      t.billingMonth === displayMonth &&
      t.installmentNumber !== null &&
      t.installmentTotal !== null &&
      t.installmentTotal > 1
  );

  // Projeção dos próximos 6 meses (usa parcelas futuras reais do banco quando disponíveis; senão projeta)
  const forecastMonths = Array.from({ length: 6 }, (_, i) => {
    const ym = addMonths(displayMonth, i);

    const realMonthCents = cardTxs
      .filter((t) => t.billingMonth === ym)
      .reduce((s, t) => s + t.amountCents, 0);

    if (i === 0 || realMonthCents > 0) {
      return { month: ym, totalCents: realMonthCents, isCurrent: i === 0 };
    }

    const projectedCents = activeInstallments.reduce((sum, tx) => {
      const currentNum = tx.installmentNumber ?? 1;
      const totalNum = tx.installmentTotal ?? 1;
      if (currentNum + i <= totalNum) {
        return sum + tx.amountCents;
      }
      return sum;
    }, 0);

    return { month: ym, totalCents: projectedCents, isCurrent: false };
  });

  const maxForecastCents = Math.max(
    ...forecastMonths.map((f) => f.totalCents),
    1
  );

  return (
    <AppShell
      userName={user.name}
      userEmail={user.email}
      workspaceName={workspaceName}
      workspaceId={workspaceId}
    >
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Cartões & Previsão de Faturas
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Controle por regime de caixa — veja exatamente o peso das parcelas
            nas próximas faturas.
          </p>
        </div>

        {/* Cartões cadastrados */}
        {cards.length === 0 ? (
          <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-400">
            Nenhum cartão sincronizado ainda. Carregue os dados de teste na{" "}
            <strong>Visão Geral</strong> para visualizar a projeção de faturas!
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {cards.map((card) => {
              const currentBillCents = cardTxs
                .filter(
                  (t) =>
                    t.bankAccountId === card.id && t.billingMonth === displayMonth
                )
                .reduce((s, t) => s + t.amountCents, 0);

              const limitCents = card.creditLimitCents ?? 0;
              const usagePct =
                limitCents > 0
                  ? Math.min(100, Math.round((currentBillCents / limitCents) * 100))
                  : 0;

              return (
                <div
                  key={card.id}
                  className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70"
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-400">
                        <CreditCard className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="font-semibold">{card.name}</p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">
                          {card.institutionName} • Fecha dia {card.closingDay ?? "—"} • Vence dia {card.dueDay ?? "—"}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 flex items-baseline justify-between">
                    <div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Fatura {formatYearMonth(displayMonth)}
                      </p>
                      <p className="text-2xl font-bold tracking-tight">
                        {formatBRL(currentBillCents)}
                      </p>
                    </div>
                    {limitCents > 0 && (
                      <div className="text-right text-xs text-zinc-500 dark:text-zinc-400">
                        <p>{usagePct}% do limite</p>
                        <p>{formatBRL(limitCents)}</p>
                      </div>
                    )}
                  </div>

                  {limitCents > 0 && (
                    <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                      <div
                        className="h-full rounded-full bg-violet-500 transition-all"
                        style={{ width: `${usagePct}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Previsão dos próximos 6 meses */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-violet-500" />
            <h2 className="text-sm font-semibold">
              Previsão de Parcelas — Próximos 6 Meses
            </h2>
          </div>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Mês atual inclui compras à vista + parcelas. Meses futuros mostram o
            valor já comprometido com parcelas em andamento.
          </p>

          <div className="mt-5 space-y-3">
            {forecastMonths.map((item) => {
              const widthPct = Math.max(
                4,
                Math.round((item.totalCents / maxForecastCents) * 100)
              );
              return (
                <div key={item.month} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">
                      {formatYearMonth(item.month)}{" "}
                      {item.isCurrent && (
                        <span className="ml-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-600 dark:text-emerald-400">
                          Atual
                        </span>
                      )}
                    </span>
                    <span className="font-semibold">
                      {formatBRL(item.totalCents)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                    <div
                      className={`h-full rounded-full transition-all ${
                        item.isCurrent ? "bg-emerald-500" : "bg-violet-500/80"
                      }`}
                      style={{
                        width: item.totalCents > 0 ? `${widthPct}%` : "0%",
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Compras parceladas ativas */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-emerald-500" />
            <h2 className="text-sm font-semibold">
              Compras Parceladas em Andamento ({activeInstallments.length})
            </h2>
          </div>

          {activeInstallments.length === 0 ? (
            <p className="mt-4 text-xs text-zinc-500 dark:text-zinc-400">
              Nenhuma compra parcelada encontrada neste mês.
            </p>
          ) : (
            <div className="mt-4 divide-y divide-zinc-100 dark:divide-zinc-800/70">
              {activeInstallments.map((tx) => {
                const card = cardMap.get(tx.bankAccountId);
                const curr = tx.installmentNumber ?? 1;
                const total = tx.installmentTotal ?? 1;
                const remainingCount = Math.max(0, total - curr);
                const remainingCents = remainingCount * tx.amountCents;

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
                        <span className="rounded-md bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-violet-600 dark:text-violet-400">
                          {curr}/{total}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                        {card?.name ?? "Cartão"} • Faltam {remainingCount}{" "}
                        parcela(s) ({formatBRL(remainingCents)})
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold">
                        {formatBRL(tx.amountCents)}
                      </p>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        por mês
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
