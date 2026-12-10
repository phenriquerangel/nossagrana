import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { workspaces, workspaceMembers } from "@/db/schema";

export async function requireWorkspaceContext() {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session?.user) {
    redirect("/login");
  }

  const memberships = await db
    .select({
      workspaceId: workspaces.id,
      workspaceName: workspaces.name,
      workspaceSlug: workspaces.slug,
      sharedSplitLabel: workspaces.sharedSplitLabel,
      sharedSplitPercent: workspaces.sharedSplitPercent,
      role: workspaceMembers.role,
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
    .where(eq(workspaceMembers.userId, session.user.id));

  const active = memberships[0] ?? null;

  return {
    user: session.user,
    activeWorkspace: active,
    workspaces: memberships,
  };
}
