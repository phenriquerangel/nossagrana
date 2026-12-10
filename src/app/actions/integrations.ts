"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { users, workspaceIntegrations, workspaceMembers } from "@/db/schema";
import { requireWorkspaceContext } from "@/lib/workspace";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import {
  PluggyBankProvider,
  type PluggyCredentials,
} from "@/lib/sync/pluggy-provider";
import { runProviderSync } from "@/lib/sync/engine";
import { runAutoCategorization } from "@/lib/ai/categorizer";

function revalidateAll() {
  revalidatePath("/");
  revalidatePath("/transacoes");
  revalidatePath("/cartoes");
  revalidatePath("/orcamentos");
  revalidatePath("/configuracoes");
}

export async function getWorkspacePluggySummary(workspaceId: string): Promise<{
  configured: boolean;
  clientIdHint: string | null;
  itemIds: string[];
}> {
  const [row] = await db
    .select()
    .from(workspaceIntegrations)
    .where(
      and(
        eq(workspaceIntegrations.workspaceId, workspaceId),
        eq(workspaceIntegrations.provider, "pluggy"),
        eq(workspaceIntegrations.isEnabled, true)
      )
    )
    .limit(1);

  if (!row) {
    return { configured: false, clientIdHint: null, itemIds: [] };
  }

  try {
    const creds = decryptSecret<PluggyCredentials>({
      encryptedPayload: row.encryptedPayload,
      iv: row.iv,
      authTag: row.authTag,
    });
    return {
      configured: Boolean(creds.clientId && creds.clientSecret),
      clientIdHint: creds.clientId
        ? `${creds.clientId.slice(0, 6)}••••${creds.clientId.slice(-4)}`
        : null,
      itemIds: creds.itemIds ?? [],
    };
  } catch {
    return { configured: false, clientIdHint: null, itemIds: [] };
  }
}

/**
 * Salva credenciais do Meu Pluggy criptografadas (AES-256-GCM) isoladas para o Workspace ativo.
 */
export async function savePluggyConfigAction(formData: FormData) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  const wsId = activeWorkspace.workspaceId;
  const inputClientId = String(formData.get("clientId") ?? "").trim();
  const inputClientSecret = String(formData.get("clientSecret") ?? "").trim();
  const rawItemIds = String(formData.get("itemIds") ?? "");

  const itemIds = rawItemIds
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  // Busca config anterior para permitir atualizar só os itemIds sem redigitar o secret
  const [existing] = await db
    .select()
    .from(workspaceIntegrations)
    .where(
      and(
        eq(workspaceIntegrations.workspaceId, wsId),
        eq(workspaceIntegrations.provider, "pluggy")
      )
    )
    .limit(1);

  let prevCreds: Partial<PluggyCredentials> = {};
  if (existing) {
    try {
      prevCreds = decryptSecret<PluggyCredentials>({
        encryptedPayload: existing.encryptedPayload,
        iv: existing.iv,
        authTag: existing.authTag,
      });
    } catch {
      prevCreds = {};
    }
  }

  const finalClientId = inputClientId || prevCreds.clientId || "";
  const finalClientSecret = inputClientSecret || prevCreds.clientSecret || "";

  if (!finalClientId || !finalClientSecret) {
    return {
      ok: false,
      error: "Informe o Client ID e o Client Secret do Meu Pluggy.",
    };
  }

  if (itemIds.length === 0) {
    return {
      ok: false,
      error: "Informe pelo menos um Item ID de banco conectado no Meu Pluggy.",
    };
  }

  const encrypted = encryptSecret({
    clientId: finalClientId,
    clientSecret: finalClientSecret,
    itemIds,
  });

  if (existing) {
    await db
      .update(workspaceIntegrations)
      .set({
        encryptedPayload: encrypted.encryptedPayload,
        iv: encrypted.iv,
        authTag: encrypted.authTag,
        isEnabled: true,
        updatedAt: new Date(),
      })
      .where(eq(workspaceIntegrations.id, existing.id));
  } else {
    await db.insert(workspaceIntegrations).values({
      workspaceId: wsId,
      provider: "pluggy",
      encryptedPayload: encrypted.encryptedPayload,
      iv: encrypted.iv,
      authTag: encrypted.authTag,
      isEnabled: true,
    });
  }

  revalidateAll();
  return { ok: true, itemCount: itemIds.length };
}

export async function removePluggyConfigAction() {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  await db
    .delete(workspaceIntegrations)
    .where(
      and(
        eq(workspaceIntegrations.workspaceId, activeWorkspace.workspaceId),
        eq(workspaceIntegrations.provider, "pluggy")
      )
    );

  revalidateAll();
  return { ok: true };
}

/**
 * Executa sincronização real com o Meu Pluggy para o Workspace ativo + auto-categorização (Regras + Gemini).
 */
export async function syncPluggyNowAction() {
  const { user, activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  const wsId = activeWorkspace.workspaceId;

  const [row] = await db
    .select()
    .from(workspaceIntegrations)
    .where(
      and(
        eq(workspaceIntegrations.workspaceId, wsId),
        eq(workspaceIntegrations.provider, "pluggy"),
        eq(workspaceIntegrations.isEnabled, true)
      )
    )
    .limit(1);

  if (!row) {
    return {
      ok: false,
      error: "Configure suas credenciais do Meu Pluggy primeiro.",
    };
  }

  try {
    const creds = decryptSecret<PluggyCredentials>({
      encryptedPayload: row.encryptedPayload,
      iv: row.iv,
      authTag: row.authTag,
    });

    const provider = new PluggyBankProvider(creds);
    const syncResult = await runProviderSync(wsId, user.id, provider);
    const aiResult = await runAutoCategorization(wsId);

    revalidateAll();
    return {
      ok: true,
      syncResult,
      aiResult,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Erro ao sincronizar com o Meu Pluggy.",
    };
  }
}

/**
 * Vincula outro usuário já cadastrado (ex: parceira/cônjuge) ao Workspace ativo.
 */
export async function addMemberToWorkspaceAction(email: string) {
  const { activeWorkspace } = await requireWorkspaceContext();
  if (!activeWorkspace) {
    return { ok: false, error: "Workspace ativo não encontrado." };
  }

  const normalized = email.trim().toLowerCase();
  if (!normalized) {
    return { ok: false, error: "Informe um e-mail válido." };
  }

  const [targetUser] = await db
    .select()
    .from(users)
    .where(eq(users.email, normalized))
    .limit(1);

  if (!targetUser) {
    return {
      ok: false,
      error:
        "Usuário ainda não cadastrado. Adicione o e-mail em ALLOWED_EMAILS, peça para fazer o Primeiro Acesso e depois vincule aqui.",
    };
  }

  // Remove de eventual workspace vazio anterior ou adiciona ao atual mantendo acesso compartilhado
  await db
    .insert(workspaceMembers)
    .values({
      workspaceId: activeWorkspace.workspaceId,
      userId: targetUser.id,
      role: "member",
    })
    .onConflictDoNothing();

  revalidateAll();
  return { ok: true, memberName: targetUser.name };
}
