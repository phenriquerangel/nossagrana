"use client";

import { useMemo, useState, useTransition } from "react";
import {
  Search,
  Plus,
  Upload,
  Repeat,
  X,
  CheckCircle2,
  Loader2,
  Sparkles,
} from "lucide-react";
import {
  createManualTransactionAction,
  importOfxCsvAction,
  updateTransactionCategoryAction,
} from "@/app/actions/finance";
import { learnRuleFromTransactionAction } from "@/app/actions/budgets-ai";
import { formatBRL, formatDateBR } from "@/lib/utils";

export interface TxItem {
  id: string;
  bankAccountId: string;
  categoryId: string | null;
  cleanDescription: string;
  rawDescription: string;
  amountCents: number;
  type: string;
  transactionDate: string;
  billingMonth: string;
  installmentNumber: number | null;
  installmentTotal: number | null;
  provider: string;
  categorizedBy?: string;
}

export interface AccountOption {
  id: string;
  name: string;
  type: string;
}

export interface CategoryOption {
  id: string;
  name: string;
  color: string;
  kind: string;
}

interface TransactionsViewProps {
  transactions: TxItem[];
  accounts: AccountOption[];
  categories: CategoryOption[];
}

export function TransactionsView({
  transactions,
  accounts,
  categories,
}: TransactionsViewProps) {
  const [search, setSearch] = useState("");
  const [accountFilter, setAccountFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [showManualForm, setShowManualForm] = useState(false);
  const [showImportForm, setShowImportForm] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [recentChange, setRecentChange] = useState<{
    txId: string;
    pattern: string;
    categoryId: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  const accountMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (accountFilter !== "all" && tx.bankAccountId !== accountFilter) {
        return false;
      }
      if (typeFilter === "expense" && tx.type !== "expense") return false;
      if (typeFilter === "income" && tx.type !== "income") return false;
      if (
        typeFilter === "internal" &&
        tx.type !== "transfer" &&
        tx.type !== "bill_payment"
      ) {
        return false;
      }
      if (
        q &&
        !tx.cleanDescription.toLowerCase().includes(q) &&
        !tx.rawDescription.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [transactions, search, accountFilter, typeFilter]);

  function handleCategoryChange(tx: TxItem, newCatId: string) {
    setFeedback(null);
    if (newCatId) {
      setRecentChange({
        txId: tx.id,
        pattern: tx.cleanDescription,
        categoryId: newCatId,
      });
    } else {
      setRecentChange(null);
    }
    startTransition(async () => {
      await updateTransactionCategoryAction(tx.id, newCatId || null);
    });
  }

  function handleLearnRule() {
    if (!recentChange) return;
    const { pattern, categoryId } = recentChange;
    setRecentChange(null);
    startTransition(async () => {
      const res = await learnRuleFromTransactionAction(pattern, categoryId);
      if (res.ok) {
        setFeedback(
          `Regra aprendida para "${pattern}"! Aplicada a ${res.updatedCount ?? 1} transação(ões).`
        );
      }
    });
  }

  function handleManualSubmit(formData: FormData) {
    setFeedback(null);
    startTransition(async () => {
      const res = await createManualTransactionAction(formData);
      if (res.ok) {
        setShowManualForm(false);
        setFeedback("Lançamento manual salvo com sucesso!");
      } else {
        setFeedback(res.error ?? "Erro ao salvar lançamento.");
      }
    });
  }

  function handleImportSubmit(formData: FormData) {
    setFeedback(null);
    startTransition(async () => {
      const res = await importOfxCsvAction(formData);
      if (res.ok && res.result) {
        setShowImportForm(false);
        setFeedback(
          `Importação concluída: ${res.result.transactionsInserted} novas, ${res.result.transactionsSkipped} deduplicadas.`
        );
      } else {
        setFeedback(res.error ?? "Erro ao importar arquivo.");
      }
    });
  }

  const todayISO = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-4">
      {/* Action Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={accounts.length === 0}
            onClick={() => {
              setShowManualForm((v) => !v);
              setShowImportForm(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Novo lançamento
          </button>

          <button
            type="button"
            disabled={accounts.length === 0}
            onClick={() => {
              setShowImportForm((v) => !v);
              setShowManualForm(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <Upload className="h-3.5 w-3.5" />
            Importar OFX / CSV
          </button>
        </div>

        {feedback && (
          <p className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>{feedback}</span>
          </p>
        )}
      </div>

      {/* Manual Entry Panel */}
      {showManualForm && (
        <form
          action={handleManualSubmit}
          className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm dark:border-emerald-900/50 dark:bg-zinc-900/80"
        >
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Novo lançamento manual</h3>
            <button
              type="button"
              onClick={() => setShowManualForm(false)}
              className="text-zinc-400 hover:text-zinc-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <input
              name="description"
              required
              placeholder="Descrição (ex: Padaria, Feira)"
              className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950"
            />
            <input
              name="amountReais"
              type="number"
              step="0.01"
              min="0.01"
              required
              placeholder="Valor total (R$)"
              className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950"
            />
            <select
              name="type"
              defaultValue="expense"
              className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950"
            >
              <option value="expense">Despesa</option>
              <option value="income">Receita</option>
            </select>
            <select
              name="bankAccountId"
              required
              className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <select
              name="categoryId"
              defaultValue=""
              className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950"
            >
              <option value="">Sem categoria</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                name="transactionDate"
                type="date"
                defaultValue={todayISO}
                required
                className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950"
              />
              <input
                name="installmentTotal"
                type="number"
                min="1"
                max="48"
                defaultValue="1"
                title="Número de parcelas"
                placeholder="Parcelas"
                className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950"
              />
            </div>
          </div>
          <div className="mt-4 flex justify-end">
            <button
              type="submit"
              disabled={isPending}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
            >
              {isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Salvar lançamento
            </button>
          </div>
        </form>
      )}

      {/* OFX / CSV Import Panel */}
      {showImportForm && (
        <form
          action={handleImportSubmit}
          className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/80"
        >
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Importar extrato OFX ou CSV</h3>
            <button
              type="button"
              onClick={() => setShowImportForm(false)}
              className="text-zinc-400 hover:text-zinc-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="mb-4 text-xs text-zinc-500 dark:text-zinc-400">
            Plano B oficial: suba o arquivo `.ofx` ou `.csv` exportado do seu
            banco. O motor aplica deduplicação e detecção de parcelas
            automaticamente.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <select
              name="bankAccountId"
              required
              className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <input
              name="file"
              type="file"
              accept=".ofx,.csv,.txt"
              required
              className="rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-100 file:px-3 file:py-1 file:text-xs file:font-medium dark:border-zinc-800 dark:bg-zinc-950 dark:file:bg-zinc-800"
            />
          </div>
          <div className="mt-4 flex justify-end">
            <button
              type="submit"
              disabled={isPending}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
            >
              {isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Importar transações
            </button>
          </div>
        </form>
      )}

      {/* Filters */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar estabelecimento ou descrição..."
            className="w-full rounded-xl border border-zinc-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-900"
          />
        </div>

        <select
          value={accountFilter}
          onChange={(e) => setAccountFilter(e.target.value)}
          className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-900"
        >
          <option value="all">Todas as contas</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-900"
        >
          <option value="all">Todos os tipos</option>
          <option value="expense">Apenas despesas</option>
          <option value="income">Apenas receitas</option>
          <option value="internal">Transf. / Pgto. fatura</option>
        </select>
      </div>

      {/* Transactions List */}
      <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
            Nenhuma transação encontrada com esses filtros.
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
            {filtered.map((tx) => {
              const acc = accountMap.get(tx.bankAccountId);
              const isIgnored =
                tx.type === "transfer" || tx.type === "bill_payment";

              return (
                <div
                  key={tx.id}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-medium">
                        {tx.cleanDescription}
                      </p>
                      {tx.installmentNumber && tx.installmentTotal && (
                        <span className="rounded-md bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-violet-600 dark:text-violet-400">
                          {tx.installmentNumber}/{tx.installmentTotal}
                        </span>
                      )}
                      {tx.categorizedBy === "gemini" && (
                        <span className="inline-flex items-center gap-0.5 rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                          <Sparkles className="h-2.5 w-2.5" />
                          IA
                        </span>
                      )}
                      {isIgnored && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                          <Repeat className="h-2.5 w-2.5" />
                          {tx.type === "bill_payment"
                            ? "Pgto. Fatura"
                            : "Transf. Interna"}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">
                      {formatDateBR(tx.transactionDate)} • {acc?.name ?? "Conta"} •{" "}
                      <span className="font-mono text-[11px] opacity-80">
                        {tx.rawDescription}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-3 sm:justify-end">
                    {!isIgnored && (
                      <div className="flex items-center gap-1.5">
                        <select
                          value={tx.categoryId ?? ""}
                          onChange={(e) =>
                            handleCategoryChange(tx, e.target.value)
                          }
                          aria-label="Categoria da transação"
                          className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-medium text-zinc-700 outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300"
                        >
                          <option value="">Sem categoria</option>
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        {recentChange?.txId === tx.id && (
                          <button
                            type="button"
                            onClick={handleLearnRule}
                            disabled={isPending}
                            title="Criar regra automática para este estabelecimento"
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                          >
                            <Sparkles className="h-3 w-3" />
                            Sempre
                          </button>
                        )}
                      </div>
                    )}

                    <p
                      className={`min-w-[100px] text-right text-sm font-semibold ${
                        isIgnored
                          ? "text-zinc-400 line-through"
                          : tx.type === "income"
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-zinc-900 dark:text-zinc-100"
                      }`}
                    >
                      {tx.type === "income"
                        ? "+"
                        : tx.type === "expense"
                          ? "-"
                          : ""}
                      {formatBRL(tx.amountCents)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
