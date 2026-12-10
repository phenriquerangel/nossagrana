import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { bankAccounts, categories, transactions } from "@/db/schema";
import { requireWorkspaceContext } from "@/lib/workspace";
import { AppShell } from "@/components/app-shell";
import { TransactionsView } from "@/components/transactions-view";

export default async function TransacoesPage() {
  const { user, activeWorkspace } = await requireWorkspaceContext();
  const workspaceId = activeWorkspace?.workspaceId ?? "";
  const workspaceName = activeWorkspace?.workspaceName ?? "Meu Workspace";

  const [txList, accountsList, categoriesList] = workspaceId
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
            Extrato Unificado
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Todas as movimentações do workspace, com troca rápida de categoria,
            lançamento manual e importação OFX/CSV.
          </p>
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
