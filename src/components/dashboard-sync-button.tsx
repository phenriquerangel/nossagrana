"use client";

import { useState, useTransition } from "react";
import { RefreshCw, CheckCircle2, AlertCircle } from "lucide-react";
import { syncPluggyNowAction } from "@/app/actions/integrations";
import { SyncMockControls } from "./sync-mock-controls";

interface DashboardSyncButtonProps {
  pluggyConfigured: boolean;
  hasMockData: boolean;
}

export function DashboardSyncButton({
  pluggyConfigured,
  hasMockData,
}: DashboardSyncButtonProps) {
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  if (!pluggyConfigured) {
    return <SyncMockControls hasMockData={hasMockData} />;
  }

  function handleSyncPluggy() {
    setFeedback(null);
    startTransition(async () => {
      const res = await syncPluggyNowAction();
      if (res.ok && res.syncResult) {
        const s = res.syncResult;
        const ai = res.aiResult;
        const aiCount = (ai?.categorizedByRules ?? 0) + (ai?.categorizedByGemini ?? 0);
        setFeedback({
          type: "success",
          text:
            s.transactionsInserted > 0
              ? `${s.transactionsInserted} nova(s) transação(ões) sincronizada(s)${aiCount > 0 ? ` • ${aiCount} categorizada(s)` : ""}!`
              : `Open Finance atualizado (${s.transactionsSkipped} já sincronizadas).`,
        });
      } else {
        setFeedback({
          type: "error",
          text: res.error ?? "Erro ao sincronizar Open Finance.",
        });
      }
    });
  }

  return (
    <div className="flex flex-col items-start gap-1.5 sm:items-end">
      <button
        type="button"
        onClick={handleSyncPluggy}
        disabled={isPending}
        className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-60"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${isPending ? "animate-spin" : ""}`} />
        {isPending ? "Sincronizando..." : "Sincronizar Open Finance"}
      </button>

      {feedback && (
        <p
          className={`inline-flex items-center gap-1.5 text-xs ${
            feedback.type === "success"
              ? "text-emerald-700 dark:text-emerald-400"
              : "text-red-600 dark:text-red-400"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </p>
      )}
    </div>
  );
}
