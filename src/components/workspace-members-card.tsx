"use client";

import { useState, useTransition } from "react";
import { Users, UserPlus, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { addMemberToWorkspaceAction } from "@/app/actions/integrations";

interface MemberItem {
  id: string;
  name: string;
  email: string;
  role: string;
}

export function WorkspaceMembersCard({ members }: { members: MemberItem[] }) {
  const [email, setEmail] = useState("");
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await addMemberToWorkspaceAction(email);
      if (res.ok) {
        setEmail("");
        setFeedback({
          type: "success",
          text: `${res.memberName} vinculado(a) ao Workspace com sucesso!`,
        });
      } else {
        setFeedback({
          type: "error",
          text: res.error ?? "Não foi possível vincular o membro.",
        });
      }
    });
  }

  return (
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
            <div className="min-w-0">
              <p className="truncate font-medium">{m.name}</p>
              <p className="truncate text-zinc-500 dark:text-zinc-400">
                {m.email}
              </p>
            </div>
            <span className="ml-2 shrink-0 rounded-md bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-600 dark:text-emerald-400">
              {m.role}
            </span>
          </div>
        ))}
      </div>

      <form onSubmit={handleAdd} className="mt-4 flex gap-2">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="E-mail do casal/família para vincular..."
          className="flex-1 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950"
        />
        <button
          type="submit"
          disabled={isPending}
          className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-zinc-700 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-300"
        >
          {isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <UserPlus className="h-3.5 w-3.5" />
          )}
          Vincular
        </button>
      </form>

      {feedback && (
        <p
          className={`mt-2.5 flex items-start gap-1.5 text-[11px] ${
            feedback.type === "success"
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-red-600 dark:text-red-400"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </p>
      )}
    </div>
  );
}
