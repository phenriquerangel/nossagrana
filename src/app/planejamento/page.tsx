import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { bankAccounts, monthlyPlanItems, transactions } from "@/db/schema";
import { requireWorkspaceContext } from "@/lib/workspace";
import { AppShell } from "@/components/app-shell";
import { MonthSelector } from "@/components/month-selector";
import { PlanningView, type PlanItemRow } from "@/components/planning-view";
import { formatYearMonth, getCurrentYearMonth } from "@/lib/utils";

interface PlanejamentoPageProps {
  searchParams: Promise<{ month?: string }>;
}

export default async function PlanejamentoPage({
  searchParams,
}: PlanejamentoPageProps) {
  const { user, activeWorkspace } = await requireWorkspaceContext();
  const workspaceId = activeWorkspace?.workspaceId ?? "";
  const workspaceName = activeWorkspace?.workspaceName ?? "Meu Workspace";
  const sharedSplitLabel = activeWorkspace?.sharedSplitLabel ?? "Casa Rafa";
  const sharedSplitPercent = activeWorkspace?.sharedSplitPercent ?? 30;

  const params = await searchParams;
  const displayMonth =
    params.month && /^\d{4}-\d{2}$/.test(params.month)
      ? params.month
      : getCurrentYearMonth();

  const [planRows, cards, monthCardTxs] = workspaceId
    ? await Promise.all([
        db
          .select()
          .from(monthlyPlanItems)
          .where(
            and(
              eq(monthlyPlanItems.workspaceId, workspaceId),
              eq(monthlyPlanItems.month, displayMonth)
            )
          )
          .orderBy(asc(monthlyPlanItems.sortOrder), asc(monthlyPlanItems.createdAt)),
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
              eq(transactions.billingMonth, displayMonth),
              eq(transactions.type, "expense")
            )
          ),
      ])
    : [[], [], []];

  const liveCardBills = cards.map((card) => {
    const totalCents = monthCardTxs
      .filter((t) => t.bankAccountId === card.id)
      .reduce((sum, t) => sum + t.amountCents, 0);

    return {
      accountId: card.id,
      name: card.name,
      institutionName: card.institutionName,
      totalCents,
    };
  });

  const typedItems: PlanItemRow[] = planRows.map((r) => ({
    id: r.id,
    month: r.month,
    kind: r.kind as PlanItemRow["kind"],
    name: r.name,
    amountCents: r.amountCents,
    isShared: r.isShared,
    isSettled: r.isSettled,
    notes: r.notes,
  }));

  return (
    <AppShell
      userName={user.name}
      userEmail={user.email}
      workspaceName={workspaceName}
      workspaceId={workspaceId}
    >
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              Planejamento — {formatYearMonth(displayMonth)}
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Contas fixas, rateio {sharedSplitLabel} ({sharedSplitPercent}%),
              valores a receber e faturas ao vivo do Open Finance.
            </p>
          </div>
          <MonthSelector basePath="/planejamento" month={displayMonth} />
        </div>

        <PlanningView
          key={displayMonth}
          month={displayMonth}
          items={typedItems}
          liveCardBills={liveCardBills}
          sharedSplitLabel={sharedSplitLabel}
          sharedSplitPercent={sharedSplitPercent}
        />
      </div>
    </AppShell>
  );
}
