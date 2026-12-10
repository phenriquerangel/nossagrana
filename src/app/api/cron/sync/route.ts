import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { workspaceIntegrations, workspaceMembers } from "@/db/schema";
import { decryptSecret } from "@/lib/crypto";
import {
  PluggyBankProvider,
  type PluggyCredentials,
} from "@/lib/sync/pluggy-provider";
import { runProviderSync } from "@/lib/sync/engine";
import { runAutoCategorization } from "@/lib/ai/categorizer";

/**
 * Endpoint agendado pelo Vercel Cron Job (vercel.json).
 * Protegido por `Authorization: Bearer <CRON_SECRET>`.
 */
export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");

  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const activeIntegrations = await db
    .select()
    .from(workspaceIntegrations)
    .where(
      and(
        eq(workspaceIntegrations.provider, "pluggy"),
        eq(workspaceIntegrations.isEnabled, true)
      )
    );

  const summary: Array<{
    workspaceId: string;
    ok: boolean;
    inserted?: number;
    categorizedByGemini?: number;
    error?: string;
  }> = [];

  for (const integration of activeIntegrations) {
    try {
      const creds = decryptSecret<PluggyCredentials>({
        encryptedPayload: integration.encryptedPayload,
        iv: integration.iv,
        authTag: integration.authTag,
      });

      const [owner] = await db
        .select({ userId: workspaceMembers.userId })
        .from(workspaceMembers)
        .where(eq(workspaceMembers.workspaceId, integration.workspaceId))
        .limit(1);

      if (!owner) continue;

      const provider = new PluggyBankProvider(creds);
      const syncResult = await runProviderSync(
        integration.workspaceId,
        owner.userId,
        provider
      );
      const aiResult = await runAutoCategorization(integration.workspaceId);

      summary.push({
        workspaceId: integration.workspaceId,
        ok: true,
        inserted: syncResult.transactionsInserted,
        categorizedByGemini: aiResult.categorizedByGemini,
      });
    } catch (err) {
      summary.push({
        workspaceId: integration.workspaceId,
        ok: false,
        error: err instanceof Error ? err.message : "Erro desconhecido",
      });
    }
  }

  return NextResponse.json({
    syncedWorkspaces: summary.length,
    summary,
  });
}
