import { and, eq } from "drizzle-orm";
import { Layers, Users } from "lucide-react";
import { db } from "@/db";
import { syncConnections, users, workspaceMembers } from "@/db/schema";
import { requireWorkspaceContext } from "@/lib/workspace";
import { getWorkspacePluggySummary } from "@/app/actions/integrations";
import { AppShell } from "@/components/app-shell";
import { IntegrationsView } from "@/components/integrations-view";

export default async function ConfiguracoesPage() {
  const { user, activeWorkspace } = await requireWorkspaceContext();
  const workspaceId = activeWorkspace?.workspaceId ?? "";
  const workspaceName = activeWorkspace?.workspaceName ?? "Meu Workspace";

  const [members, pluggySummary, pluggyConn] = workspaceId
    ? await Promise.all([
        db
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
            role: workspaceMembers.role,
          })
          .from(workspaceMembers)
          .innerJoin(users, eq(workspaceMembers.userId, users.id))
          .where(eq(workspaceMembers.workspaceId, workspaceId)),
        getWorkspacePluggySummary(workspaceId),
        db
          .select({ lastSyncedAt: syncConnections.lastSyncedAt })
          .from(syncConnections)
          .where(
            and(
              eq(syncConnections.workspaceId, workspaceId),
              eq(syncConnections.provider, "pluggy")
            )
          )
          .limit(1),
      ])
    : [[], { configured: false, clientIdHint: null, itemIds: [] }, []];

  const lastSyncedAt = pluggyConn[0]?.lastSyncedAt
    ? new Intl.DateTimeFormat("pt-BR", {
        dateStyle: "short",
        timeStyle: "short",
      }).format(pluggyConn[0].lastSyncedAt)
    : null;

  return (
    <AppShell
      userName={user.name}
      userEmail={user.email}
      workspaceName={workspaceName}
      workspaceId={workspaceId}
    >
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Configurações</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Gestão do Workspace (Account ID), membros e Open Finance via Meu
            Pluggy.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Layers className="h-4 w-4 text-emerald-500" />
              <span>Identidade do Workspace</span>
            </div>
            <div className="mt-4 space-y-2 text-xs">
              <p className="text-zinc-500 dark:text-zinc-400">
                Nome:{" "}
                <strong className="text-zinc-900 dark:text-zinc-100">
                  {workspaceName}
                </strong>
              </p>
              <p className="text-zinc-500 dark:text-zinc-400">
                Account ID (UUID):{" "}
                <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] text-zinc-800 dark:bg-zinc-950 dark:text-zinc-200">
                  {workspaceId}
                </code>
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Users className="h-4 w-4 text-violet-500" />
              <span>Membros com Acesso ({members.length})</span>
            </div>
            <div className="mt-4 space-y-2">
              {members.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between rounded-xl bg-zinc-50 px-3 py-2 text-xs dark:bg-zinc-950"
                >
                  <div>
                    <p className="font-medium">{m.name}</p>
                    <p className="text-zinc-500 dark:text-zinc-400">{m.email}</p>
                  </div>
                  <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-600 dark:text-emerald-400">
                    {m.role}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <IntegrationsView
          pluggyConfigured={pluggySummary.configured}
          clientIdHint={pluggySummary.clientIdHint}
          itemIds={pluggySummary.itemIds}
          lastSyncedAt={lastSyncedAt}
        />
      </div>
    </AppShell>
  );
}
