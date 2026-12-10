"use client";

import { useState, useTransition } from "react";
import {
  Plus,
  Trash2,
  Check,
  Users,
  Copy,
  CreditCard,
  TrendingUp,
  TrendingDown,
  Wallet,
  HandCoins,
  Settings2,
} from "lucide-react";
import {
  copyPreviousMonthPlanAction,
  createPlanItemAction,
  deletePlanItemAction,
  togglePlanItemSettledAction,
  togglePlanItemSharedAction,
  updatePlanItemAmountAction,
  updateWorkspaceSplitConfigAction,
} from "@/app/actions/planning";
import { formatBRL } from "@/lib/utils";

export interface PlanItemRow {
  id: string;
  month: string;
  kind: "income" | "fixed_expense" | "variable_expense" | "receivable";
  name: string;
  amountCents: number;
  isShared: boolean;
  isSettled: boolean;
  notes: string | null;
}

export interface LiveCardBill {
  accountId: string;
  name: string;
  institutionName: string;
  totalCents: number;
}

interface PlanningViewProps {
  month: string;
  items: PlanItemRow[];
  liveCardBills: LiveCardBill[];
  sharedSplitLabel: string;
  sharedSplitPercent: number;
}

export function PlanningView({
  month,
  items,
  liveCardBills,
  sharedSplitLabel,
  sharedSplitPercent,
}: PlanningViewProps) {
  const [isPending, startTransition] = useTransition();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [addingKind, setAddingKind] = useState<
    "income" | "fixed_expense" | "variable_expense" | "receivable" | null
  >(null);
  const [newName, setNewName] = useState("");
  const [newAmount, setNewAmount] = useState("");
  const [newShared, setNewShared] = useState(false);
  const [showSplitEdit, setShowSplitEdit] = useState(false);
  const [splitLabel, setSplitLabel] = useState(sharedSplitLabel);
  const [splitPercent, setSplitPercent] = useState(String(sharedSplitPercent));

  const fixedItems = items.filter((i) => i.kind === "fixed_expense");
  const variableItems = items.filter((i) => i.kind === "variable_expense");
  const incomeItems = items.filter((i) => i.kind === "income");
  const receivableItems = items.filter((i) => i.kind === "receivable");

  // Fórmulas idênticas às da planilha!
  const totalFixedCents = fixedItems.reduce((s, i) => s + i.amountCents, 0);
  const sharedBaseCents = fixedItems
    .filter((i) => i.isShared)
    .reduce((s, i) => s + i.amountCents, 0);
  const sharedSplitCents = Math.round(
    (sharedBaseCents * sharedSplitPercent) / 100
  );

  const totalLiveCardsCents = liveCardBills.reduce(
    (s, c) => s + c.totalCents,
    0
  );
  const totalManualVariableCents = variableItems.reduce(
    (s, i) => s + i.amountCents,
    0
  );
  const totalVariableCents = totalLiveCardsCents + totalManualVariableCents;

  const totalReceivableCents = receivableItems.reduce(
    (s, i) => s + i.amountCents,
    0
  );
  const totalManualIncomeCents = incomeItems.reduce(
    (s, i) => s + i.amountCents,
    0
  );
  const totalIncomeCents =
    totalManualIncomeCents + totalReceivableCents + sharedSplitCents;

  const totalDebtsCents = totalFixedCents + totalVariableCents;
  const remainingCents = totalIncomeCents - totalDebtsCents;

  const paidFixedCount = fixedItems.filter((i) => i.isSettled).length;

  function startEdit(item: PlanItemRow) {
    setEditingId(item.id);
    setEditValue((item.amountCents / 100).toFixed(2));
  }

  function saveEdit(itemId: string) {
    const parsed = Number.parseFloat(editValue.replace(",", "."));
    setEditingId(null);
    if (Number.isNaN(parsed) || parsed < 0) return;
    startTransition(async () => {
      await updatePlanItemAmountAction(itemId, parsed);
    });
  }

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!addingKind || !newName.trim()) return;
    const amt = Number.parseFloat(newAmount.replace(",", ".") || "0");
    if (Number.isNaN(amt) || amt < 0) return;

    const kind = addingKind;
    const name = newName.trim();
    const isShared = newShared;

    setAddingKind(null);
    setNewName("");
    setNewAmount("");
    setNewShared(false);

    startTransition(async () => {
      await createPlanItemAction({
        month,
        kind,
        name,
        amountReais: amt,
        isShared,
      });
    });
  }

  function handleSaveSplit(e: React.FormEvent) {
    e.preventDefault();
    const pct = Number.parseInt(splitPercent, 10);
    if (Number.isNaN(pct)) return;
    setShowSplitEdit(false);
    startTransition(async () => {
      await updateWorkspaceSplitConfigAction(splitLabel, pct);
    });
  }

  function renderAmountCell(item: PlanItemRow) {
    if (editingId === item.id) {
      return (
        <input
          type="number"
          step="0.01"
          min="0"
          autoFocus
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onBlur={() => saveEdit(item.id)}
          onKeyDown={(e) => {
            if (e.key === "Enter") saveEdit(item.id);
            if (e.key === "Escape") setEditingId(null);
          }}
          className="w-24 rounded-lg border border-emerald-500 bg-white px-2 py-0.5 text-right text-xs font-semibold outline-none dark:bg-zinc-950"
        />
      );
    }

    return (
      <button
        type="button"
        onClick={() => startEdit(item)}
        title="Clique para editar valor"
        className="rounded-md px-1.5 py-0.5 text-right text-xs font-semibold transition hover:bg-zinc-100 dark:hover:bg-zinc-800"
      >
        {formatBRL(item.amountCents)}
      </button>
    );
  }

  return (
    <div className="space-y-6">
      {/* Botão Copiar Mês Anterior quando o mês estiver vazio */}
      {items.length === 0 && (
        <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-dashed border-zinc-300 bg-white p-5 sm:flex-row dark:border-zinc-700 dark:bg-zinc-900/50">
          <div className="text-xs text-zinc-600 dark:text-zinc-400">
            <p className="font-semibold text-zinc-900 dark:text-zinc-100">
              Este mês ainda não tem contas fixas ou receitas lançadas.
            </p>
            <p className="mt-0.5">
              Você pode copiar toda a estrutura do mês anterior em 1 clique!
            </p>
          </div>
          <button
            type="button"
            disabled={isPending}
            onClick={() =>
              startTransition(async () => {
                await copyPreviousMonthPlanAction(month);
              })
            }
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
          >
            <Copy className="h-3.5 w-3.5" />
            Copiar do mês anterior
          </button>
        </div>
      )}

      {/* 4 Cards Resumo (os números-chave da planilha) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400">
            <span className="text-xs font-medium uppercase tracking-wider">
              Entradas Previstas
            </span>
            <TrendingUp className="h-4 w-4 text-emerald-500" />
          </div>
          <p className="mt-2.5 text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">
            {formatBRL(totalIncomeCents)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
            Inclui {sharedSplitLabel} ({formatBRL(sharedSplitCents)})
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400">
            <span className="text-xs font-medium uppercase tracking-wider">
              Contas Fixas
            </span>
            <Wallet className="h-4 w-4 text-amber-500" />
          </div>
          <p className="mt-2.5 text-2xl font-bold tracking-tight">
            {formatBRL(totalFixedCents)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
            {paidFixedCount} de {fixedItems.length} paga(s)
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400">
            <span className="text-xs font-medium uppercase tracking-wider">
              Variáveis & Cartões
            </span>
            <CreditCard className="h-4 w-4 text-violet-500" />
          </div>
          <p className="mt-2.5 text-2xl font-bold tracking-tight">
            {formatBRL(totalVariableCents)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
            Dívidas totais: {formatBRL(totalDebtsCents)}
          </p>
        </div>

        <div
          className={`rounded-2xl border p-5 shadow-sm ${
            remainingCents >= 0
              ? "border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/60 dark:bg-emerald-950/30"
              : "border-rose-200 bg-rose-50/60 dark:border-rose-900/60 dark:bg-rose-950/30"
          }`}
        >
          <div className="flex items-center justify-between text-zinc-600 dark:text-zinc-300">
            <span className="text-xs font-semibold uppercase tracking-wider">
              Total que Sobra
            </span>
            <TrendingDown
              className={`h-4 w-4 ${
                remainingCents >= 0 ? "text-emerald-600" : "text-rose-600"
              }`}
            />
          </div>
          <p
            className={`mt-2.5 text-2xl font-bold tracking-tight ${
              remainingCents >= 0
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-rose-700 dark:text-rose-400"
            }`}
          >
            {formatBRL(remainingCents)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
            Entradas − (Fixas + Variáveis)
          </p>
        </div>
      </div>

      {/* Formulário inline de adicionar item */}
      {addingKind && (
        <form
          onSubmit={handleAdd}
          className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm dark:border-emerald-900/50 dark:bg-zinc-900/80"
        >
          <div className="grid gap-2.5 sm:grid-cols-4">
            <input
              type="text"
              required
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nome do item..."
              className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-500 sm:col-span-2 dark:border-zinc-800 dark:bg-zinc-950"
            />
            <input
              type="number"
              step="0.01"
              min="0"
              value={newAmount}
              onChange={(e) => setNewAmount(e.target.value)}
              placeholder="Valor (R$)"
              className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950"
            />
            <div className="flex items-center justify-end gap-2">
              {addingKind === "fixed_expense" && (
                <label className="inline-flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300">
                  <input
                    type="checkbox"
                    checked={newShared}
                    onChange={(e) => setNewShared(e.target.checked)}
                    className="rounded border-zinc-300 text-emerald-600"
                  />
                  {sharedSplitPercent}%
                </label>
              )}
              <button
                type="submit"
                disabled={isPending}
                className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Salvar
              </button>
              <button
                type="button"
                onClick={() => setAddingKind(null)}
                className="rounded-xl border border-zinc-200 px-2.5 py-2 text-xs text-zinc-500 hover:bg-zinc-100 dark:border-zinc-800 dark:hover:bg-zinc-800"
              >
                Cancelar
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Grid Principal em 2 Colunas */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* COLUNA ESQUERDA: Saídas (Fixas + Variáveis/Cartões) */}
        <div className="space-y-6">
          {/* Contas Fixas */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">Contas Fixas</h2>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Clique no valor para editar • Marque{" "}
                  <strong>{sharedSplitPercent}%</strong> para ratear em{" "}
                  {sharedSplitLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddingKind("fixed_expense")}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Plus className="h-3.5 w-3.5" />
                Fixa
              </button>
            </div>

            <div className="mt-4 divide-y divide-zinc-100 dark:divide-zinc-800/70">
              {fixedItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        startTransition(async () => {
                          await togglePlanItemSettledAction(
                            item.id,
                            !item.isSettled
                          );
                        })
                      }
                      aria-label="Marcar como paga"
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                        item.isSettled
                          ? "border-emerald-500 bg-emerald-500 text-white"
                          : "border-zinc-300 dark:border-zinc-700"
                      }`}
                    >
                      {item.isSettled && <Check className="h-3.5 w-3.5" />}
                    </button>
                    <div className="min-w-0">
                      <p
                        className={`truncate text-xs font-medium ${
                          item.isSettled ? "text-zinc-400 line-through" : ""
                        }`}
                      >
                        {item.name}
                      </p>
                      {item.notes && (
                        <p className="text-[10px] text-zinc-400">{item.notes}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        startTransition(async () => {
                          await togglePlanItemSharedAction(
                            item.id,
                            !item.isShared
                          );
                        })
                      }
                      title={`Ratear ${sharedSplitPercent}% em ${sharedSplitLabel}`}
                      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold transition ${
                        item.isShared
                          ? "bg-violet-500/15 text-violet-600 dark:text-violet-400"
                          : "bg-zinc-100 text-zinc-400 hover:text-zinc-600 dark:bg-zinc-800 dark:text-zinc-500"
                      }`}
                    >
                      <Users className="h-2.5 w-2.5" />
                      {sharedSplitPercent}%
                    </button>

                    {renderAmountCell(item)}

                    <button
                      type="button"
                      onClick={() =>
                        startTransition(async () => {
                          await deletePlanItemAction(item.id);
                        })
                      }
                      aria-label="Remover item"
                      className="rounded p-1 text-zinc-400 hover:text-red-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-zinc-100 pt-3 text-xs font-semibold dark:border-zinc-800">
              <span>Total Fixa</span>
              <span>{formatBRL(totalFixedCents)}</span>
            </div>
          </div>

          {/* Contas Variáveis & Cartões (Open Finance ao vivo!) */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">
                  Variáveis & Cartões de Crédito
                </h2>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Cartões conectados atualizam sozinhos via Open Finance
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddingKind("variable_expense")}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Plus className="h-3.5 w-3.5" />
                Variável
              </button>
            </div>

            <div className="mt-4 divide-y divide-zinc-100 dark:divide-zinc-800/70">
              {liveCardBills.map((card) => (
                <div
                  key={card.accountId}
                  className="flex items-center justify-between gap-2 py-2.5 first:pt-0"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <CreditCard className="h-4 w-4 shrink-0 text-violet-500" />
                    <span className="truncate text-xs font-medium">
                      {card.name}
                    </span>
                    <span className="rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                      Open Finance
                    </span>
                  </div>
                  <span className="text-xs font-semibold">
                    {formatBRL(card.totalCents)}
                  </span>
                </div>
              ))}

              {variableItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 py-2.5 last:pb-0"
                >
                  <span className="truncate text-xs font-medium">
                    {item.name}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {renderAmountCell(item)}
                    <button
                      type="button"
                      onClick={() =>
                        startTransition(async () => {
                          await deletePlanItemAction(item.id);
                        })
                      }
                      aria-label="Remover item"
                      className="rounded p-1 text-zinc-400 hover:text-red-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-zinc-100 pt-3 text-xs font-semibold dark:border-zinc-800">
              <span>Total Variável</span>
              <span>{formatBRL(totalVariableCents)}</span>
            </div>
          </div>
        </div>

        {/* COLUNA DIREITA: Entradas (Receitas + Casa Rafa + A Receber) */}
        <div className="space-y-6">
          {/* Receitas Previstas */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">
                  Receitas Previstas (Líquido)
                </h2>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Salário, extras, rateio da casa e valores a receber
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowSplitEdit((v) => !v)}
                  title="Configurar percentual de rateio"
                  className="rounded-lg border border-zinc-200 p-1.5 text-zinc-500 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setAddingKind("income")}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Receita
                </button>
              </div>
            </div>

            {showSplitEdit && (
              <form
                onSubmit={handleSaveSplit}
                className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950"
              >
                <input
                  type="text"
                  value={splitLabel}
                  onChange={(e) => setSplitLabel(e.target.value)}
                  placeholder="Nome do rateio"
                  className="flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                />
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={splitPercent}
                  onChange={(e) => setSplitPercent(e.target.value)}
                  className="w-16 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-center text-xs dark:border-zinc-800 dark:bg-zinc-900"
                />
                <span className="text-xs text-zinc-500">%</span>
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white"
                >
                  Salvar
                </button>
              </form>
            )}

            <div className="mt-4 divide-y divide-zinc-100 dark:divide-zinc-800/70">
              {incomeItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 py-2.5 first:pt-0"
                >
                  <span className="truncate text-xs font-medium">
                    {item.name}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {renderAmountCell(item)}
                    <button
                      type="button"
                      onClick={() =>
                        startTransition(async () => {
                          await deletePlanItemAction(item.id);
                        })
                      }
                      aria-label="Remover receita"
                      className="rounded p-1 text-zinc-400 hover:text-red-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}

              {/* Linha automática Casa Rafa (30%) */}
              <div className="flex items-center justify-between gap-2 py-2.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium">
                    {sharedSplitLabel}
                  </span>
                  <span className="rounded-md bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-violet-600 dark:text-violet-400">
                    Auto {sharedSplitPercent}% de {formatBRL(sharedBaseCents)}
                  </span>
                </div>
                <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  {formatBRL(sharedSplitCents)}
                </span>
              </div>

              {/* Linha automática A Receber */}
              <div className="flex items-center justify-between gap-2 py-2.5 last:pb-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium">A receber</span>
                  <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                    Soma automática
                  </span>
                </div>
                <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  {formatBRL(totalReceivableCents)}
                </span>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-zinc-100 pt-3 text-xs font-semibold dark:border-zinc-800">
              <span>Salário Total Líquido</span>
              <span className="text-emerald-600 dark:text-emerald-400">
                {formatBRL(totalIncomeCents)}
              </span>
            </div>
          </div>

          {/* A Receber (Até dia 7) */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <HandCoins className="h-4 w-4 text-emerald-500" />
                <div>
                  <h2 className="text-sm font-semibold">
                    A Receber (Até dia 7)
                  </h2>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Reembolsos e acertos de terceiros no mês
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAddingKind("receivable")}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Plus className="h-3.5 w-3.5" />
                A receber
              </button>
            </div>

            {receivableItems.length === 0 ? (
              <p className="mt-4 text-xs text-zinc-500 dark:text-zinc-400">
                Nenhum reembolso pendente neste mês.
              </p>
            ) : (
              <div className="mt-4 divide-y divide-zinc-100 dark:divide-zinc-800/70">
                {receivableItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          startTransition(async () => {
                            await togglePlanItemSettledAction(
                              item.id,
                              !item.isSettled
                            );
                          })
                        }
                        aria-label="Marcar como recebido"
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                          item.isSettled
                            ? "border-emerald-500 bg-emerald-500 text-white"
                            : "border-zinc-300 dark:border-zinc-700"
                        }`}
                      >
                        {item.isSettled && <Check className="h-3.5 w-3.5" />}
                      </button>
                      <span
                        className={`truncate text-xs font-medium ${
                          item.isSettled ? "text-zinc-400 line-through" : ""
                        }`}
                      >
                        {item.name}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {renderAmountCell(item)}
                      <button
                        type="button"
                        onClick={() =>
                          startTransition(async () => {
                            await deletePlanItemAction(item.id);
                          })
                        }
                        aria-label="Remover item"
                        className="rounded p-1 text-zinc-400 hover:text-red-500"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
