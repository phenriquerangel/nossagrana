import { eq, count } from "drizzle-orm";
import {
  Wallet,
  CreditCard,
  TrendingDown,
  Sparkles,
  CheckCircle2,
  ShieldCheck,
} from "lucide-react";
import { db } from "@/db";
import { bankAccounts, categories, transactions } from "@/db/schema";
import { requireWorkspaceContext } from "@/lib/workspace";
import { AppShell } from "@/components/app-shell";
import { formatBRL } from "@/lib/utils";

export default async function DashboardPage() {
  const { user, activeWorkspace } = await requireWorkspaceContext();

  const workspaceId = activeWorkspace?.workspaceId ?? "";
  const workspaceName = activeWorkspace?.workspaceName ?? "Meu Workspace";

  const [accountsList, [txStats], [catStats]] = workspaceId
    ? await Promise.all([
        db
          .select()
          .from(bankAccounts)
          .where(eq(bankAccounts.workspaceId, workspaceId)),
        db
          .select({ total: count() })
          .from(transactions)
          .where(eq(transactions.workspaceId, workspaceId)),
        db
          .select({ total: count() })
          .from(categories)
          .where(eq(categories.workspaceId, workspaceId)),
      ])
    : [[], [{ total: 0 }], [{ total: 0 }]];

  const totalCheckingCents = accountsList
    .filter((a) => a.type === "checking" || a.type === "savings" || a.type === "cash")
    .reduce((acc, a) => acc + a.balanceCents, 0);

  const totalCardsCents = accountsList
    .filter((a) => a.type === "credit_card")
    .reduce((acc, a) => acc + Math.abs(a.balanceCents), 0);

  return (
    <AppShell
      userName={user.name}
      userEmail={user.email}
      workspaceName={workspaceName}
      workspaceId={workspaceId}
    >
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              Olá, {user.name.split(" ")[0]} 👋
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Visão consolidada do workspace{" "}
              <span className="font-medium text-zinc-900 dark:text-zinc-200">
                {workspaceName}
              </span>
            </p>
          </div>
          <div className="inline-flex items-center gap-2 self-start rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-400">
            <ShieldCheck className="h-3.5 w-3.5" />
            Neon PostgreSQL Conectado
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid gap-4 sm:grid-cols-3">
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
              {accountsList.filter((a) => a.type !== "credit_card").length}{" "}
              conta(s) ativa(s)
            </p>
          </div>

          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400">
              <span className="text-xs font-medium uppercase tracking-wider">
                Faturas em Aberto
              </span>
              <CreditCard className="h-4 w-4 text-violet-500" />
            </div>
            <p className="mt-3 text-2xl font-bold tracking-tight">
              {formatBRL(totalCardsCents)}
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Regime de caixa (parcelas do mês)
            </p>
          </div>

          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400">
              <span className="text-xs font-medium uppercase tracking-wider">
                Transações no Mês
              </span>
              <TrendingDown className="h-4 w-4 text-amber-500" />
            </div>
            <p className="mt-3 text-2xl font-bold tracking-tight">
              {txStats?.total ?? 0}
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {catStats?.total ?? 0} categorias prontas no workspace
            </p>
          </div>
        </div>

        {/* Phase 1 Status Card */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Sparkles className="h-4 w-4 text-emerald-500" />
            <span>Fase 1 concluída — Fundação Multi-Workspace ativa</span>
          </div>
          <p className="mt-1.5 text-sm text-zinc-500 dark:text-zinc-400">
            Seu ambiente já está rodando com isolamento por Workspace, banco
            PostgreSQL na Neon, autenticação por allowlist e criptografia
            AES-256 pronta para as integrações.
          </p>

          <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
            {[
              "Schema Multi-Workspace (13 tabelas) no Neon",
              "Login protegido por Allowlist de e-mails",
              "Categorias brasileiras padrão criadas automaticamente",
              "Próximo passo: Fase 2 — Contas, Cartões, Parcelas e Mock/OFX",
            ].map((item) => (
              <div
                key={item}
                className="flex items-center gap-2 rounded-xl bg-zinc-50 px-3.5 py-2.5 text-xs font-medium text-zinc-700 dark:bg-zinc-950 dark:text-zinc-300"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
