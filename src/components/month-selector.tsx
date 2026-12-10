"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight, Calendar } from "lucide-react";
import { addMonths, formatYearMonth } from "@/lib/utils";

interface MonthSelectorProps {
  basePath: string;
  month: string;
}

export function MonthSelector({ basePath, month }: MonthSelectorProps) {
  const prevMonth = addMonths(month, -1);
  const nextMonth = addMonths(month, 1);

  return (
    <div className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white p-1 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <Link
        href={`${basePath}?month=${prevMonth}`}
        aria-label="Mês anterior"
        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
      >
        <ChevronLeft className="h-4 w-4" />
      </Link>

      <div className="inline-flex items-center gap-1.5 px-2.5 text-xs font-semibold">
        <Calendar className="h-3.5 w-3.5 text-emerald-500" />
        <span className="min-w-[68px] text-center">
          {formatYearMonth(month)}
        </span>
      </div>

      <Link
        href={`${basePath}?month=${nextMonth}`}
        aria-label="Próximo mês"
        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
      >
        <ChevronRight className="h-4 w-4" />
      </Link>
    </div>
  );
}
