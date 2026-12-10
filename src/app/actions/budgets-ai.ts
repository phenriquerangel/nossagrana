"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  budgets,
  categories,
  categorizationRules,
  transactions,
  workspaceIntegrations,
} from "@/db/schema";
import { requireWorkspaceContext } from "@/lib/workspace";
import { encryptSecret } from "@/lib/crypto";
import {
  applyWorkspaceRules,
  runAutoCategorization,
} from "@/lib/ai/categorizer";

function revalidateAll() {
  revalidatePath("/");
  revalidatePath("/orcamentos");
  revalidatePath("/transacoes");
  revalidatePath("/configuracoes");
}

const budgetSchema = z.object({
  categoryId: z.string().uuid(),
  month: z.string().regex(/^\d{4}-\d{2}$/),
  limitReais: z.coerce.number().min(0),
});

export async function upsertBudgetAction(
  categoryId: string,
  month: string,
  limitReais: number
) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  const parsed = budgetSchema.safeParse({ categoryId, month, limitReais });
  if (!parsed.success) {
    return { ok: false, error: "Valor de limite inválido." };
  }

  const wsId = activeWorkspace.workspaceId;
  const limitCents = Math.round(parsed.data.limitReais * 100);

  if (limitCents === 0) {
    await db
      .delete(budgets)
      .where(
        and(
          eq(budgets.workspaceId, wsId),
          eq(budgets.categoryId, categoryId),
          eq(budgets.month, month)
        )
      );
    revalidateAll();
    return { ok: true };
  }

  const existing = await db
    .select({ id: budgets.id })
    .from(budgets)
    .where(
      and(
        eq(budgets.workspaceId, wsId),
        eq(budgets.categoryId, categoryId),
        eq(budgets.month, month)
      )
    )
    .limit(1);

  if (existing[0]) {
    await db
      .update(budgets)
      .set({ limitCents })
      .where(eq(budgets.id, existing[0].id));
  } else {
    await db.insert(budgets).values({
      workspaceId: wsId,
      categoryId,
      month,
      limitCents,
    });
  }

  revalidateAll();
  return { ok: true };
}

const ruleSchema = z.object({
  matchPattern: z.string().min(2).max(120),
  matchType: z.enum(["contains", "exact", "regex"]).default("contains"),
  categoryId: z.string().uuid(),
  cleanNameOverride: z.string().max(120).optional().or(z.literal("")),
});

export async function createRuleAction(formData: FormData) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  const parsed = ruleSchema.safeParse({
    matchPattern: formData.get("matchPattern"),
    matchType: formData.get("matchType") || "contains",
    categoryId: formData.get("categoryId"),
    cleanNameOverride: formData.get("cleanNameOverride") || "",
  });

  if (!parsed.success) {
    return { ok: false, error: "Preencha o texto de busca e a categoria." };
  }

  const wsId = activeWorkspace.workspaceId;

  await db.insert(categorizationRules).values({
    workspaceId: wsId,
    matchPattern: parsed.data.matchPattern.trim(),
    matchType: parsed.data.matchType,
    categoryId: parsed.data.categoryId,
    cleanNameOverride: parsed.data.cleanNameOverride?.trim() || null,
    priority: 100,
  });

  const applied = await applyWorkspaceRules(wsId);
  revalidateAll();
  return { ok: true, applied };
}

/**
 * Aprendizado em 1 clique direto do Extrato: cria regra a partir da descrição e aplica retroativamente.
 */
export async function learnRuleFromTransactionAction(
  matchPattern: string,
  categoryId: string
) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  const pattern = matchPattern.trim();
  if (pattern.length < 2 || !categoryId) {
    return { ok: false, error: "Padrão ou categoria inválidos." };
  }

  const wsId = activeWorkspace.workspaceId;

  // Evita duplicar regra idêntica no mesmo workspace
  const existing = await db
    .select({ id: categorizationRules.id })
    .from(categorizationRules)
    .where(
      and(
        eq(categorizationRules.workspaceId, wsId),
        eq(categorizationRules.matchPattern, pattern)
      )
    )
    .limit(1);

  if (existing[0]) {
    await db
      .update(categorizationRules)
      .set({ categoryId })
      .where(eq(categorizationRules.id, existing[0].id));
  } else {
    await db.insert(categorizationRules).values({
      workspaceId: wsId,
      matchPattern: pattern,
      matchType: "contains",
      categoryId,
      priority: 50,
    });
  }

  // Aplica também às transações já existentes com o mesmo padrão
  const wsTxs = await db
    .select()
    .from(transactions)
    .where(eq(transactions.workspaceId, wsId));

  const lower = pattern.toLowerCase();
  let updatedCount = 0;

  for (const tx of wsTxs) {
    if (tx.type === "transfer" || tx.type === "bill_payment") continue;
    if (
      tx.rawDescription.toLowerCase().includes(lower) ||
      tx.cleanDescription.toLowerCase().includes(lower)
    ) {
      await db
        .update(transactions)
        .set({ categoryId, categorizedBy: "rule", updatedAt: new Date() })
        .where(eq(transactions.id, tx.id));
      updatedCount += 1;
    }
  }

  revalidateAll();
  return { ok: true, updatedCount };
}

export async function deleteRuleAction(ruleId: string) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  await db
    .delete(categorizationRules)
    .where(
      and(
        eq(categorizationRules.id, ruleId),
        eq(categorizationRules.workspaceId, activeWorkspace.workspaceId)
      )
    );

  revalidateAll();
  return { ok: true };
}

export async function runAutoCategorizeAction() {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  const result = await runAutoCategorization(activeWorkspace.workspaceId);
  revalidateAll();
  return { ok: true, result };
}

/**
 * Salva (criptografada com AES-256-GCM) a chave da Google Gemini API para o Workspace ativo.
 */
export async function saveWorkspaceGeminiKeyAction(apiKey: string) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  const wsId = activeWorkspace.workspaceId;
  const trimmed = apiKey.trim();

  if (!trimmed) {
    await db
      .delete(workspaceIntegrations)
      .where(
        and(
          eq(workspaceIntegrations.workspaceId, wsId),
          eq(workspaceIntegrations.provider, "gemini")
        )
      );
    revalidateAll();
    return { ok: true, removed: true };
  }

  const encrypted = encryptSecret({ apiKey: trimmed });

  const existing = await db
    .select({ id: workspaceIntegrations.id })
    .from(workspaceIntegrations)
    .where(
      and(
        eq(workspaceIntegrations.workspaceId, wsId),
        eq(workspaceIntegrations.provider, "gemini")
      )
    )
    .limit(1);

  if (existing[0]) {
    await db
      .update(workspaceIntegrations)
      .set({
        encryptedPayload: encrypted.encryptedPayload,
        iv: encrypted.iv,
        authTag: encrypted.authTag,
        isEnabled: true,
        updatedAt: new Date(),
      })
      .where(eq(workspaceIntegrations.id, existing[0].id));
  } else {
    await db.insert(workspaceIntegrations).values({
      workspaceId: wsId,
      provider: "gemini",
      encryptedPayload: encrypted.encryptedPayload,
      iv: encrypted.iv,
      authTag: encrypted.authTag,
      isEnabled: true,
    });
  }

  revalidateAll();
  return { ok: true, removed: false };
}

const categorySchema = z.object({
  name: z.string().min(2).max(48),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#10b981"),
  kind: z.enum(["expense", "income"]).default("expense"),
});

export async function createCategoryAction(formData: FormData) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  const parsed = categorySchema.safeParse({
    name: formData.get("name"),
    color: formData.get("color") || "#10b981",
    kind: formData.get("kind") || "expense",
  });

  if (!parsed.success) {
    return { ok: false, error: "Informe um nome válido para a categoria." };
  }

  await db.insert(categories).values({
    workspaceId: activeWorkspace.workspaceId,
    name: parsed.data.name.trim(),
    color: parsed.data.color,
    kind: parsed.data.kind,
    icon: "tag",
    isSystem: false,
  });

  revalidateAll();
  return { ok: true };
}

export async function deleteCategoryAction(categoryId: string) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  await db
    .delete(categories)
    .where(
      and(
        eq(categories.id, categoryId),
        eq(categories.workspaceId, activeWorkspace.workspaceId)
      )
    );

  revalidateAll();
  return { ok: true };
}
