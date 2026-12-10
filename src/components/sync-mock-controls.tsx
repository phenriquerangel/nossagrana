"use client";

import { useState, useTransition } from "react";
import { RefreshCw, Trash2, CheckCircle2 } from "lucide-react";
import {
  clearMockDataAction,
  syncMockDataAction,
} from "@/app/actions/finance";

interface SyncMockControlsProps {
  hasMockData: boolean;
}

export function SyncMockControls({ hasMockData }: SyncMockControlsProps) {
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<string | null>(null);

  function handleSync() {
    setFeedback(null);
    startTransition(async () => {
      const res = await syncMockDataAction();
      if (res.ok && res.result) {
        const r = res.result;
        if (r.transactionsInserted > 0) {
          setFeedback(
            `${r.transactionsInserted} novas transações sincronizadas (${r.transfersDetected} transf. interna e ${r.billPaymentsDetected} pgto. de fatura detectados).`
          );
        } else {
          setFeedback(
            `Tudo atualizado! ${r.transactionsSkipped} transações já sincronizadas (deduplicação OK).`
          );
        }
      } else {
        setFeedback(res.error ?? "Erro ao sincronizar.");
      }
    });
  }

  function handleClear() {
    setFeedback(null);
    startTransition(async () => {
      const res = await clearMockDataAction();
      if (res.ok) {
        setFeedback("Dados de teste (Mock) removidos.");
      }
    });
  }

  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleSync}
          disabled={isPending}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isPending ? "animate-spin" : ""}`} />
          {hasMockData ? "Sincronizar agora (Mock)" : "Carregar dados de teste (Mock BR)"}
        </button>

        {hasMockData && (
          <button
            type="button"
            onClick={handleClear}
            disabled={isPending}
            title="Limpar dados de teste (Mock)"
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-red-900/60 dark:hover:bg-red-950/40 dark:hover:text-red-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Limpar Mock
          </button>
        )}
      </div>

      {feedback && (
        <p className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{feedback}</span>
        </p>
      )}
    </div>
  );
}
