import { BarChart3, PieChart } from "lucide-react";
import { formatBRL, formatYearMonth } from "@/lib/utils";

export interface CategorySpendItem {
  categoryId: string;
  name: string;
  color: string;
  totalCents: number;
  pct: number;
}

export interface MonthlyTrendItem {
  month: string;
  incomeCents: number;
  expenseCents: number;
  isCurrent: boolean;
}

interface DashboardChartsProps {
  categorySpend: CategorySpendItem[];
  monthlyTrend: MonthlyTrendItem[];
  displayMonth: string;
}

export function DashboardCharts({
  categorySpend,
  monthlyTrend,
  displayMonth,
}: DashboardChartsProps) {
  const maxTrendCents = Math.max(
    ...monthlyTrend.flatMap((m) => [m.incomeCents, m.expenseCents]),
    1
  );

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Gastos por Categoria */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <PieChart className="h-4 w-4 text-emerald-500" />
            <h2 className="text-sm font-semibold">
              Gastos por Categoria ({formatYearMonth(displayMonth)})
            </h2>
          </div>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Top {Math.min(categorySpend.length, 7)}
          </span>
        </div>

        {categorySpend.length === 0 ? (
          <p className="mt-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
            Sem despesas categorizadas neste mês.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {categorySpend.slice(0, 7).map((item) => (
              <div key={item.categoryId} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="font-medium">{item.name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {item.pct}%
                    </span>
                    <span className="min-w-[82px] text-right font-semibold">
                      {formatBRL(item.totalCents)}
                    </span>
                  </div>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.max(2, item.pct)}%`,
                      backgroundColor: item.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Evolução dos Últimos 6 Meses */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-violet-500" />
            <h2 className="text-sm font-semibold">
              Evolução — Últimos 6 Meses
            </h2>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Receitas
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-rose-500" />
              Despesas
            </span>
          </div>
        </div>

        <div className="mt-5 grid h-44 grid-cols-6 items-end gap-2 sm:gap-3">
          {monthlyTrend.map((m) => {
            const incHeight =
              m.incomeCents > 0
                ? Math.max(6, Math.round((m.incomeCents / maxTrendCents) * 100))
                : 0;
            const expHeight =
              m.expenseCents > 0
                ? Math.max(6, Math.round((m.expenseCents / maxTrendCents) * 100))
                : 0;
            const shortLabel = formatYearMonth(m.month).split(" ")[0];

            return (
              <div
                key={m.month}
                className="flex h-full flex-col items-center justify-end gap-2"
              >
                <div className="flex h-36 w-full items-end justify-center gap-1">
                  <div
                    title={`Receitas ${formatYearMonth(m.month)}: ${formatBRL(m.incomeCents)}`}
                    className="w-3 rounded-t-md bg-emerald-500/90 transition-all sm:w-4"
                    style={{ height: `${incHeight}%` }}
                  />
                  <div
                    title={`Despesas ${formatYearMonth(m.month)}: ${formatBRL(m.expenseCents)}`}
                    className="w-3 rounded-t-md bg-rose-500/85 transition-all sm:w-4"
                    style={{ height: `${expHeight}%` }}
                  />
                </div>
                <span
                  className={`text-[11px] font-medium ${
                    m.isCurrent
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-zinc-500 dark:text-zinc-400"
                  }`}
                >
                  {shortLabel}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
