"use client";

import { useState, useTransition } from "react";
import { Sparkles, Send, Loader2, AlertCircle } from "lucide-react";
import { askFinancialAssistantAction } from "@/app/actions/assistant";

const SUGGESTIONS = [
  "Onde gastei mais nos últimos 3 meses?",
  "Quais assinaturas ou gastos recorrentes eu tenho?",
  "Como estão minhas parcelas futuras para os próximos meses?",
];

export function FinancialAssistant() {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const [modelUsed, setModelUsed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function ask(q: string) {
    const trimmed = q.trim();
    if (!trimmed) return;
    setQuestion(trimmed);
    setError(null);
    startTransition(async () => {
      const res = await askFinancialAssistantAction(trimmed);
      if (res.ok && res.answer) {
        setAnswer(res.answer);
        setModelUsed(res.modelUsed ?? null);
      } else {
        setError(res.error ?? "Erro ao consultar o assistente.");
      }
    });
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    ask(question);
  }

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-emerald-500" />
          <h2 className="text-sm font-semibold">
            Pergunte ao NossaGrana (IA)
          </h2>
        </div>
        {modelUsed && (
          <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
            {modelUsed}
          </span>
        )}
      </div>

      <form onSubmit={handleSubmit} className="mt-3 flex gap-2">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ex: Quanto gastei em Alimentação nos últimos 3 meses?"
          className="flex-1 rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2 text-xs outline-none transition focus:border-emerald-500 focus:bg-white dark:border-zinc-800 dark:bg-zinc-950 dark:focus:bg-zinc-900"
        />
        <button
          type="submit"
          disabled={isPending || !question.trim()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
        >
          {isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Send className="h-3.5 w-3.5" />
          )}
          Perguntar
        </button>
      </form>

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            disabled={isPending}
            onClick={() => ask(s)}
            className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] text-zinc-600 transition hover:border-emerald-300 hover:text-emerald-700 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400 dark:hover:border-emerald-800 dark:hover:text-emerald-400"
          >
            {s}
          </button>
        ))}
      </div>

      {error && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {answer && (
        <div className="mt-4 whitespace-pre-wrap rounded-xl border border-emerald-200/70 bg-emerald-50/40 p-4 text-xs leading-relaxed text-zinc-800 dark:border-emerald-900/40 dark:bg-emerald-950/20 dark:text-zinc-200">
          {answer}
        </div>
      )}
    </div>
  );
}
