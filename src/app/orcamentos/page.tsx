import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import {
  budgets,
  categories,
  categorizationRules,
  transactions,
} from "@/db/schema";
import { requireWorkspaceContext } from "@/lib/workspace";
import { resolveGeminiApiKey } from "@/lib/ai/categorizer";
import { AppShell } from "@/components/app-shell";
import { BudgetsView } from "@/components/budgets-view";
import { MonthSelector } from "@/components/month-selector";
import { formatYearMonth, getCurrentYearMonth } from "@/lib/utils";

interface OrcamentosPageProps {
  searchParams: Promise<{ month?: string }>;
}

export default async function OrcamentosPage({
  searchParams,
}: OrcamentosPageProps) {
  const { user, activeWorkspace } = await requireWorkspaceContext();
  const workspaceId = activeWorkspace?.workspaceId ?? "";
  const workspaceName = activeWorkspace?.workspaceName ?? "Meu Workspace";
  const params = await searchParams;
  const displayMonth =
    params.month && /^\d{4}-\d{2}$/.test(params.month)
      ? params.month
      : getCurrentYearMonth();

  const [wsCategories, wsBudgets, monthExpenses, wsRules, uncatTxs, geminiKey] =
    workspaceId
      ? await Promise.all([
          db
            .select()
            .from(categories)
            .where(eq(categories.workspaceId, workspaceId))
            .orderBy(asc(categories.name)),
          db
            .select()
            .from(budgets)
            .where(
              and(
                eq(budgets.workspaceId, workspaceId),
                eq(budgets.month, displayMonth)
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
          db
            .select()
            .from(categorizationRules)
            .where(eq(categorizationRules.workspaceId, workspaceId))
            .orderBy(asc(categorizationRules.priority)),
          db
            .select({ id: transactions.id })
            .from(transactions)
            .where(
              and(
                eq(transactions.workspaceId, workspaceId),
                isNull(transactions.categoryId),
                inArray(transactions.type, ["expense", "income"])
              )
            ),
          resolveGeminiApiKey(workspaceId),
        ])
      : [[], [], [], [], [], null];

  const budgetByCat = new Map(wsBudgets.map((b) => [b.categoryId, b.limitCents]));
  const catNameById = new Map(wsCategories.map((c) => [c.id, c.name]));

  const spentByCat = new Map<string, number>();
  for (const tx of monthExpenses) {
    if (!tx.categoryId) continue;
    spentByCat.set(
      tx.categoryId,
      (spentByCat.get(tx.categoryId) ?? 0) + tx.amountCents
    );
  }

  const budgetRows = wsCategories
    .filter((c) => c.kind === "expense")
    .map((c) => ({
      categoryId: c.id,
      categoryName: c.name,
      color: c.color,
      spentCents: spentByCat.get(c.id) ?? 0,
      limitCents: budgetByCat.get(c.id) ?? 0,
    }));

  const ruleRows = wsRules.map((r) => ({
    id: r.id,
    matchPattern: r.matchPattern,
    matchType: r.matchType,
    categoryId: r.categoryId,
    categoryName: catNameById.get(r.categoryId) ?? "Categoria",
    cleanNameOverride: r.cleanNameOverride,
  }));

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
              Orçamentos & IA — {formatYearMonth(displayMonth)}
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Defina limites mensais, crie categorias personalizadas e
              automatize a classificação com Gemini.
            </p>
          </div>
          <MonthSelector basePath="/orcamentos" month={displayMonth} />
        </div>

        <BudgetsView
          key={displayMonth}
          currentMonth={displayMonth}
          budgetRows={budgetRows}
          rules={ruleRows}
          allCategories={wsCategories.map((c) => ({
            id: c.id,
            name: c.name,
            kind: c.kind,
            color: c.color,
            isSystem: c.isSystem,
          }))}
          uncategorizedCount={uncatTxs.length}
          geminiConfigured={Boolean(geminiKey)}
        />
      </div>
    </AppShell>
  );
}
