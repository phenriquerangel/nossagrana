"use client";

import { useState, useTransition } from "react";
import {
  Sparkles,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  KeyRound,
  Loader2,
  Wand2,
} from "lucide-react";
import {
  createCategoryAction,
  createRuleAction,
  deleteCategoryAction,
  deleteRuleAction,
  runAutoCategorizeAction,
  saveWorkspaceGeminiKeyAction,
  upsertBudgetAction,
} from "@/app/actions/budgets-ai";
import { formatBRL } from "@/lib/utils";

export interface BudgetRow {
  categoryId: string;
  categoryName: string;
  color: string;
  spentCents: number;
  limitCents: number;
}

export interface RuleRow {
  id: string;
  matchPattern: string;
  matchType: string;
  categoryId: string;
  categoryName: string;
  cleanNameOverride: string | null;
}

export interface SimpleCategory {
  id: string;
  name: string;
  kind: string;
  color: string;
  isSystem: boolean;
}

const COLOR_PALETTE = [
  "#10b981",
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
  "#f97316",
  "#eab308",
  "#06b6d4",
  "#ef4444",
];

interface BudgetsViewProps {
  currentMonth: string;
  budgetRows: BudgetRow[];
  rules: RuleRow[];
  allCategories: SimpleCategory[];
  uncategorizedCount: number;
  geminiConfigured: boolean;
}

export function BudgetsView({
  currentMonth,
  budgetRows,
  rules,
  allCategories,
  uncategorizedCount,
  geminiConfigured,
}: BudgetsViewProps) {
  const [isPending, startTransition] = useTransition();
  const [draftLimits, setDraftLimits] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      budgetRows.map((b) => [
        b.categoryId,
        b.limitCents > 0 ? String(b.limitCents / 100) : "",
      ])
    )
  );
  const [aiFeedback, setAiFeedback] = useState<string | null>(null);
  const [showGeminiConfig, setShowGeminiConfig] = useState(false);
  const [geminiKeyInput, setGeminiKeyInput] = useState("");
  const [showRuleForm, setShowRuleForm] = useState(false);
  const [showCatForm, setShowCatForm] = useState(false);
  const [selectedColor, setSelectedColor] = useState(COLOR_PALETTE[0]);

  const totalBudgeted = budgetRows.reduce((s, b) => s + b.limitCents, 0);
  const totalSpentInBudgeted = budgetRows
    .filter((b) => b.limitCents > 0)
    .reduce((s, b) => s + b.spentCents, 0);
  const overallPct =
    totalBudgeted > 0
      ? Math.min(100, Math.round((totalSpentInBudgeted / totalBudgeted) * 100))
      : 0;

  function handleSaveBudget(categoryId: string) {
    const raw = (draftLimits[categoryId] ?? "").replace(",", ".");
    const num = raw === "" ? 0 : Number.parseFloat(raw);
    if (Number.isNaN(num) || num < 0) return;

    startTransition(async () => {
      await upsertBudgetAction(categoryId, currentMonth, num);
    });
  }

  function handleRunAI() {
    setAiFeedback(null);
    startTransition(async () => {
      const res = await runAutoCategorizeAction();
      if (res.ok && res.result) {
        const r = res.result;
        if (r.geminiError) {
          setAiFeedback(
            `Regras: ${r.categorizedByRules} categorizada(s). Erro no Gemini: ${r.geminiError}`
          );
        } else if (!r.geminiConfigured && r.remainingUncategorized > 0) {
          setAiFeedback(
            `Regras: ${r.categorizedByRules} categorizada(s). Restam ${r.remainingUncategorized} sem categoria — configure sua chave do Google Gemini para classificar com IA!`
          );
        } else {
          setAiFeedback(
            `Concluído! ${r.categorizedByRules} por regras + ${r.categorizedByGemini} pelo Gemini${
              r.modelUsed ? ` (${r.modelUsed})` : ""
            } • ${r.remainingUncategorized} pendente(s).`
          );
        }
      }
    });
  }

  function handleSaveGeminiKey(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await saveWorkspaceGeminiKeyAction(geminiKeyInput);
      if (res.ok) {
        setGeminiKeyInput("");
        setShowGeminiConfig(false);
        setAiFeedback(
          res.removed
            ? "Chave do Gemini removida deste Workspace."
            : "Chave do Gemini salva com criptografia AES-256 neste Workspace!"
        );
      }
    });
  }

  function handleCreateRule(formData: FormData) {
    startTransition(async () => {
      const res = await createRuleAction(formData);
      if (res.ok) {
        setShowRuleForm(false);
        setAiFeedback(
          `Regra criada! ${res.applied ?? 0} transação(ões) pendente(s) categorizada(s).`
        );
      }
    });
  }

  function handleDeleteRule(ruleId: string) {
    startTransition(async () => {
      await deleteRuleAction(ruleId);
    });
  }

  function handleCreateCategory(formData: FormData) {
    formData.set("color", selectedColor);
    startTransition(async () => {
      const res = await createCategoryAction(formData);
      if (res.ok) {
        setShowCatForm(false);
      }
    });
  }

  function handleDeleteCategory(categoryId: string) {
    startTransition(async () => {
      await deleteCategoryAction(categoryId);
    });
  }

  return (
    <div className="space-y-6">
      {/* Resumo Geral de Orçamento */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Saúde do Orçamento Mensal
            </p>
            <p className="mt-1 text-2xl font-bold tracking-tight">
              {formatBRL(totalSpentInBudgeted)}{" "}
              <span className="text-sm font-normal text-zinc-500 dark:text-zinc-400">
                de {formatBRL(totalBudgeted)} planejados
              </span>
            </p>
          </div>
          <span
            className={`self-start rounded-full px-3 py-1 text-xs font-semibold ${
              totalBudgeted === 0
                ? "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"
                : overallPct >= 100
                  ? "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                  : overallPct >= 80
                    ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                    : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
            }`}
          >
            {totalBudgeted === 0 ? "Defina seus limites abaixo" : `${overallPct}% utilizado`}
          </span>
        </div>

        {totalBudgeted > 0 && (
          <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
            <div
              className={`h-full rounded-full transition-all ${
                overallPct >= 100
                  ? "bg-rose-500"
                  : overallPct >= 80
                    ? "bg-amber-500"
                    : "bg-emerald-500"
              }`}
              style={{ width: `${overallPct}%` }}
            />
          </div>
        )}
      </div>

      {/* Limites por Categoria */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold">Limites por Categoria</h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Digite o limite mensal em reais e clique em Salvar (0 remove o limite).
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCatForm((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Nova categoria
          </button>
        </div>

        {showCatForm && (
          <form
            action={handleCreateCategory}
            className="mt-3 space-y-3 rounded-xl border border-emerald-200 bg-zinc-50 p-3.5 dark:border-emerald-900/50 dark:bg-zinc-950"
          >
            <div className="grid gap-2.5 sm:grid-cols-3">
              <input
                name="name"
                required
                placeholder="Nome (ex: Pets, Viagens, Educação)"
                className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-emerald-500 sm:col-span-2 dark:border-zinc-800 dark:bg-zinc-900"
              />
              <select
                name="kind"
                defaultValue="expense"
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-900"
              >
                <option value="expense">Despesa</option>
                <option value="income">Receita</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {COLOR_PALETTE.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setSelectedColor(hex)}
                    aria-label={`Cor ${hex}`}
                    className={`h-5 w-5 rounded-full transition ${
                      selectedColor === hex
                        ? "ring-2 ring-zinc-900 ring-offset-2 dark:ring-white dark:ring-offset-zinc-950"
                        : ""
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
              <button
                type="submit"
                disabled={isPending}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Criar categoria
              </button>
            </div>
          </form>
        )}

        <div className="mt-4 divide-y divide-zinc-100 dark:divide-zinc-800/70">
          {budgetRows.map((row) => {
            const pct =
              row.limitCents > 0
                ? Math.round((row.spentCents / row.limitCents) * 100)
                : 0;
            const barWidth = Math.min(100, pct);
            const isOver = row.limitCents > 0 && row.spentCents > row.limitCents;
            const isWarn = row.limitCents > 0 && pct >= 80 && !isOver;

            return (
              <div key={row.categoryId} className="space-y-2 py-3.5 first:pt-0 last:pb-0">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: row.color }}
                    />
                    <span className="text-sm font-medium">{row.categoryName}</span>
                    {!allCategories.find((c) => c.id === row.categoryId)?.isSystem && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(row.categoryId)}
                        title="Remover categoria personalizada"
                        className="rounded p-0.5 text-zinc-400 hover:text-red-500"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                    {isOver && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                        <AlertTriangle className="h-3 w-3" />
                        Estourado ({pct}%)
                      </span>
                    )}
                    {isWarn && (
                      <span className="rounded-md bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                        Atenção ({pct}%)
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-xs text-zinc-500 dark:text-zinc-400">
                      Gasto: <strong>{formatBRL(row.spentCents)}</strong>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min="0"
                        step="50"
                        placeholder="Limite R$"
                        value={draftLimits[row.categoryId] ?? ""}
                        onChange={(e) =>
                          setDraftLimits((prev) => ({
                            ...prev,
                            [row.categoryId]: e.target.value,
                          }))
                        }
                        className="w-28 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950"
                      />
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleSaveBudget(row.categoryId)}
                        className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                      >
                        Salvar
                      </button>
                    </div>
                  </div>
                </div>

                {row.limitCents > 0 && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                    <div
                      className={`h-full rounded-full transition-all ${
                        isOver
                          ? "bg-rose-500"
                          : isWarn
                            ? "bg-amber-500"
                            : "bg-emerald-500"
                      }`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Painel de IA (Gemini) + Regras Aprendidas */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Google Gemini Auto-Categorização */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-emerald-500" />
              <h2 className="text-sm font-semibold">
                Categorização Inteligente (Gemini)
              </h2>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                geminiConfigured
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
              }`}
            >
              {geminiConfigured ? "Gemini Ativo" : "Chave pendente"}
            </span>
          </div>

          <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
            Primeiro aplicamos suas regras rápidas (custo zero). O que sobrar sem
            categoria é enviado em lote ao <strong>Google Gemini</strong> para
            limpar nomes de maquininha e classificar automaticamente.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isPending}
              onClick={handleRunAI}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-60"
            >
              {isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wand2 className="h-3.5 w-3.5" />
              )}
              Categorizar agora ({uncategorizedCount} pendente
              {uncategorizedCount === 1 ? "" : "s"})
            </button>

            <button
              type="button"
              onClick={() => setShowGeminiConfig((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <KeyRound className="h-3.5 w-3.5" />
              {geminiConfigured ? "Trocar chave" : "Configurar Gemini Key"}
            </button>
          </div>

          {showGeminiConfig && (
            <form
              onSubmit={handleSaveGeminiKey}
              className="mt-4 space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950"
            >
              <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                Google Gemini API Key (salva criptografada AES-256 neste Workspace)
              </label>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={geminiKeyInput}
                  onChange={(e) => setGeminiKeyInput(e.target.value)}
                  placeholder="AIza..."
                  className="flex-1 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-900"
                />
                <button
                  type="submit"
                  disabled={isPending}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  Salvar
                </button>
              </div>
            </form>
          )}

          {aiFeedback && (
            <p className="mt-3 flex items-start gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{aiFeedback}</span>
            </p>
          )}
        </div>

        {/* Regras Determinísticas */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              Regras Aprendidas ({rules.length})
            </h2>
            <button
              type="button"
              onClick={() => setShowRuleForm((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Plus className="h-3.5 w-3.5" />
              Nova regra
            </button>
          </div>

          {showRuleForm && (
            <form
              action={handleCreateRule}
              className="mt-3 space-y-2.5 rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950"
            >
              <input
                name="matchPattern"
                required
                placeholder="Se descrição contiver (ex: UBER, IFOOD, SPOTIFY)"
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-900"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  name="categoryId"
                  required
                  className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-900"
                >
                  {allCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <input
                  name="cleanNameOverride"
                  placeholder="Nome limpo (opcional)"
                  className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-900"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isPending}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  Criar e aplicar
                </button>
              </div>
            </form>
          )}

          {rules.length === 0 ? (
            <p className="mt-4 text-xs text-zinc-500 dark:text-zinc-400">
              Nenhuma regra criada ainda. Você pode criar acima ou clicar em{" "}
              <strong>Sempre aplicar</strong> ao mudar a categoria de qualquer
              transação no Extrato!
            </p>
          ) : (
            <div className="mt-3 divide-y divide-zinc-100 dark:divide-zinc-800/70">
              {rules.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-mono font-medium">
                      &ldquo;{r.matchPattern}&rdquo;
                    </p>
                    <p className="text-zinc-500 dark:text-zinc-400">
                      → <strong>{r.categoryName}</strong>
                      {r.cleanNameOverride ? ` (${r.cleanNameOverride})` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteRule(r.id)}
                    aria-label="Remover regra"
                    className="rounded-lg p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
