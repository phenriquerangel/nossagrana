import { PieChart, Sparkles } from "lucide-react";
import { requireWorkspaceContext } from "@/lib/workspace";
import { AppShell } from "@/components/app-shell";

export default async function OrcamentosPage() {
  const { user, activeWorkspace } = await requireWorkspaceContext();

  return (
    <AppShell
      userName={user.name}
      userEmail={user.email}
      workspaceName={activeWorkspace?.workspaceName ?? "Meu Workspace"}
      workspaceId={activeWorkspace?.workspaceId ?? ""}
    >
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Orçamentos & IA</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Limites mensais por categoria + categorização automática com Google
            Gemini.
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <PieChart className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-base font-semibold">
            Chegando na Fase 3!
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-zinc-500 dark:text-zinc-400">
            Aqui você vai definir limites mensais por categoria e deixar o{" "}
            <span className="inline-flex items-center gap-1 font-medium text-zinc-900 dark:text-zinc-100">
              <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
              Google Gemini
            </span>{" "}
            categorizar transações novas automaticamente e aprender com seus
            ajustes.
          </p>
        </div>
      </div>
    </AppShell>
  );
}
