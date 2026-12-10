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
import { formatYearMonth, getCurrentYearMonth } from "@/lib/utils";

export default async function OrcamentosPage() {
  const { user, activeWorkspace } = await requireWorkspaceContext();
  const workspaceId = activeWorkspace?.workspaceId ?? "";
  const workspaceName = activeWorkspace?.workspaceName ?? "Meu Workspace";
  const currentMonth = getCurrentYearMonth();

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
                eq(budgets.month, currentMonth)
              )
            ),
          db
            .select()
            .from(transactions)
            .where(
              and(
                eq(transactions.workspaceId, workspaceId),
                eq(transactions.billingMonth, currentMonth),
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
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Orçamentos & IA — {formatYearMonth(currentMonth)}
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Defina seus limites mensais por categoria e automatize a
            classificação com Regras + Google Gemini.
          </p>
        </div>

        <BudgetsView
          currentMonth={currentMonth}
          budgetRows={budgetRows}
          rules={ruleRows}
          allCategories={wsCategories.map((c) => ({
            id: c.id,
            name: c.name,
            kind: c.kind,
          }))}
          uncategorizedCount={uncatTxs.length}
          geminiConfigured={Boolean(geminiKey)}
        />
      </div>
    </AppShell>
  );
}
