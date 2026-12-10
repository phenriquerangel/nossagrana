"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { monthlyPlanItems, workspaces } from "@/db/schema";
import { requireWorkspaceContext } from "@/lib/workspace";
import { addMonths } from "@/lib/utils";

function revalidatePlanning() {
  revalidatePath("/planejamento");
  revalidatePath("/");
}

const createItemSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  kind: z.enum(["income", "fixed_expense", "variable_expense", "receivable"]),
  name: z.string().min(1).max(120),
  amountReais: z.coerce.number().min(0),
  isShared: z.boolean().default(false),
  notes: z.string().max(120).optional().or(z.literal("")),
});

export async function createPlanItemAction(input: {
  month: string;
  kind: "income" | "fixed_expense" | "variable_expense" | "receivable";
  name: string;
  amountReais: number;
  isShared?: boolean;
  notes?: string;
}) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  const parsed = createItemSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Dados inválidos." };
  }

  await db.insert(monthlyPlanItems).values({
    workspaceId: activeWorkspace.workspaceId,
    month: parsed.data.month,
    kind: parsed.data.kind,
    name: parsed.data.name.trim(),
    amountCents: Math.round(parsed.data.amountReais * 100),
    isShared: parsed.data.kind === "fixed_expense" ? parsed.data.isShared : false,
    isSettled: false,
    notes: parsed.data.notes?.trim() || null,
  });

  revalidatePlanning();
  return { ok: true };
}

export async function updatePlanItemAmountAction(
  itemId: string,
  amountReais: number
) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  if (Number.isNaN(amountReais) || amountReais < 0) {
    return { ok: false, error: "Valor inválido." };
  }

  await db
    .update(monthlyPlanItems)
    .set({
      amountCents: Math.round(amountReais * 100),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(monthlyPlanItems.id, itemId),
        eq(monthlyPlanItems.workspaceId, activeWorkspace.workspaceId)
      )
    );

  revalidatePlanning();
  return { ok: true };
}

export async function togglePlanItemSharedAction(
  itemId: string,
  isShared: boolean
) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  await db
    .update(monthlyPlanItems)
    .set({ isShared, updatedAt: new Date() })
    .where(
      and(
        eq(monthlyPlanItems.id, itemId),
        eq(monthlyPlanItems.workspaceId, activeWorkspace.workspaceId)
      )
    );

  revalidatePlanning();
  return { ok: true };
}

export async function togglePlanItemSettledAction(
  itemId: string,
  isSettled: boolean
) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  await db
    .update(monthlyPlanItems)
    .set({ isSettled, updatedAt: new Date() })
    .where(
      and(
        eq(monthlyPlanItems.id, itemId),
        eq(monthlyPlanItems.workspaceId, activeWorkspace.workspaceId)
      )
    );

  revalidatePlanning();
  return { ok: true };
}

export async function deletePlanItemAction(itemId: string) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  await db
    .delete(monthlyPlanItems)
    .where(
      and(
        eq(monthlyPlanItems.id, itemId),
        eq(monthlyPlanItems.workspaceId, activeWorkspace.workspaceId)
      )
    );

  revalidatePlanning();
  return { ok: true };
}

export async function copyPreviousMonthPlanAction(targetMonth: string) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  const wsId = activeWorkspace.workspaceId;
  const prevMonth = addMonths(targetMonth, -1);

  const prevItems = await db
    .select()
    .from(monthlyPlanItems)
    .where(
      and(
        eq(monthlyPlanItems.workspaceId, wsId),
        eq(monthlyPlanItems.month, prevMonth)
      )
    )
    .orderBy(asc(monthlyPlanItems.sortOrder));

  if (prevItems.length === 0) {
    return { ok: false, error: "O mês anterior não tem itens para copiar." };
  }

  await db.insert(monthlyPlanItems).values(
    prevItems.map((item) => ({
      workspaceId: wsId,
      month: targetMonth,
      kind: item.kind,
      name: item.name,
      amountCents: item.amountCents,
      isShared: item.isShared,
      isSettled: false,
      notes: item.notes,
      sortOrder: item.sortOrder,
    }))
  );

  revalidatePlanning();
  return { ok: true, copied: prevItems.length };
}

export async function updateWorkspaceSplitConfigAction(
  label: string,
  percent: number
) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  const cleanLabel = label.trim().slice(0, 48) || "Casa Rafa";
  const cleanPercent = Math.min(100, Math.max(0, Math.round(percent)));

  await db
    .update(workspaces)
    .set({
      sharedSplitLabel: cleanLabel,
      sharedSplitPercent: cleanPercent,
      updatedAt: new Date(),
    })
    .where(eq(workspaces.id, activeWorkspace.workspaceId));

  revalidatePlanning();
  return { ok: true };
}
