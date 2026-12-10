"use client";

import { useState, useTransition } from "react";
import {
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Trash2,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Loader2,
} from "lucide-react";
import {
  removePluggyConfigAction,
  savePluggyConfigAction,
  syncPluggyNowAction,
} from "@/app/actions/integrations";

interface IntegrationsViewProps {
  pluggyConfigured: boolean;
  clientIdHint: string | null;
  itemIds: string[];
  lastSyncedAt: string | null;
}

export function IntegrationsView({
  pluggyConfigured,
  clientIdHint,
  itemIds,
  lastSyncedAt,
}: IntegrationsViewProps) {
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  function handleSave(formData: FormData) {
    setFeedback(null);
    startTransition(async () => {
      const res = await savePluggyConfigAction(formData);
      if (res.ok) {
        setFeedback({
          type: "success",
          text: `Credenciais do Meu Pluggy salvas com criptografia AES-256 (${res.itemCount} banco(s) configurado(s))!`,
        });
      } else {
        setFeedback({
          type: "error",
          text: res.error ?? "Erro ao salvar credenciais.",
        });
      }
    });
  }

  function handleSync() {
    setFeedback(null);
    startTransition(async () => {
      const res = await syncPluggyNowAction();
      if (res.ok && res.syncResult) {
        const s = res.syncResult;
        const ai = res.aiResult;
        setFeedback({
          type: "success",
          text: `Open Finance sincronizado! ${s.accountsSynced} conta(s), ${s.transactionsInserted} nova(s), ${s.transactionsSkipped} deduplicada(s)${
            ai && (ai.categorizedByRules > 0 || ai.categorizedByGemini > 0)
              ? ` • IA/Regras: ${ai.categorizedByRules + ai.categorizedByGemini} categorizada(s)`
              : ""
          }.`,
        });
      } else {
        setFeedback({
          type: "error",
          text: res.error ?? "Erro ao sincronizar com o Meu Pluggy.",
        });
      }
    });
  }

  function handleRemove() {
    setFeedback(null);
    startTransition(async () => {
      const res = await removePluggyConfigAction();
      if (res.ok) {
        setFeedback({
          type: "success",
          text: "Credenciais do Meu Pluggy removidas deste Workspace.",
        });
      }
    });
  }

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-emerald-500" />
          <h2 className="text-sm font-semibold">
            Open Finance — Meu Pluggy (Isolado por Workspace)
          </h2>
        </div>

        <span
          className={`self-start rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
            pluggyConfigured
              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
              : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
          }`}
        >
          {pluggyConfigured ? "Conectado (AES-256)" : "Não configurado"}
        </span>
      </div>

      {/* Passo a passo rápido */}
      <div className="mt-3 rounded-xl bg-zinc-50 p-3.5 text-xs text-zinc-600 dark:bg-zinc-950 dark:text-zinc-400">
        <p className="font-medium text-zinc-900 dark:text-zinc-200">
          Como conectar seus bancos de graça (Open Finance oficial):
        </p>
        <ol className="mt-1.5 list-decimal space-y-1 pl-4">
          <li>
            Acesse{" "}
            <a
              href="https://meu.pluggy.ai"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 font-medium text-emerald-600 hover:underline dark:text-emerald-400"
            >
              meu.pluggy.ai
              <ExternalLink className="h-3 w-3" />
            </a>{" "}
            e conecte suas contas/cartões via Open Finance.
          </li>
          <li>
            No painel de desenvolvedor da Pluggy, crie uma aplicação vinculada e
            copie seu <strong>Client ID</strong>, <strong>Client Secret</strong>{" "}
            e o(s) <strong>Item ID(s)</strong> de cada banco conectado.
          </li>
          <li>
            Cole abaixo — tudo é criptografado com <strong>AES-256-GCM</strong>{" "}
            no servidor e nunca aparece no GitHub nem para outros Workspaces.
          </li>
        </ol>
      </div>

      {/* Formulário */}
      <form action={handleSave} className="mt-4 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Pluggy Client ID {clientIdHint ? `(atual: ${clientIdHint})` : ""}
            </label>
            <input
              name="clientId"
              type="text"
              placeholder={
                pluggyConfigured
                  ? "Deixe em branco para manter o atual"
                  : "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
              }
              className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Pluggy Client Secret
            </label>
            <input
              name="clientSecret"
              type="password"
              placeholder={
                pluggyConfigured
                  ? "Deixe em branco para manter o atual"
                  : "Cole seu Client Secret"
              }
              className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
            Item IDs dos bancos conectados (um por linha ou separados por vírgula)
          </label>
          <textarea
            name="itemIds"
            rows={3}
            defaultValue={itemIds.join("\n")}
            placeholder="ex: 4f8a2c10-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
            className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={isPending}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-60"
            >
              {isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Salvar credenciais (AES-256)
            </button>

            {pluggyConfigured && (
              <button
                type="button"
                onClick={handleSync}
                disabled={isPending}
                className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-60 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-400 dark:hover:bg-emerald-950"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isPending ? "animate-spin" : ""}`}
                />
                Sincronizar Open Finance agora
              </button>
            )}
          </div>

          {pluggyConfigured && (
            <button
              type="button"
              onClick={handleRemove}
              disabled={isPending}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-red-900/60 dark:hover:bg-red-950/40 dark:hover:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Desconectar
            </button>
          )}
        </div>
      </form>

      {lastSyncedAt && (
        <p className="mt-3 text-[11px] text-zinc-500 dark:text-zinc-400">
          Última sincronização Open Finance: <strong>{lastSyncedAt}</strong> •
          Cron diário configurado em <code>/api/cron/sync</code> (07:00 UTC).
        </p>
      )}

      {feedback && (
        <div
          className={`mt-3 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
              : "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <p className="mt-4 inline-flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
        <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
        Suas chaves são criptografadas com AES-256-GCM no servidor antes de
        chegar ao PostgreSQL.
      </p>
    </div>
  );
}
