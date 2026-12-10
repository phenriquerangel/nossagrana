import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { isEmailAllowed } from "@/lib/utils";
import { eq } from "drizzle-orm";

const DEFAULT_CATEGORIES = [
  { name: "Alimentação", icon: "utensils", color: "#f97316", kind: "expense" },
  { name: "Mercado", icon: "shopping-cart", color: "#10b981", kind: "expense" },
  { name: "Transporte", icon: "car", color: "#3b82f6", kind: "expense" },
  { name: "Moradia", icon: "home", color: "#8b5cf6", kind: "expense" },
  { name: "Saúde", icon: "heart-pulse", color: "#ef4444", kind: "expense" },
  { name: "Lazer", icon: "sparkles", color: "#ec4899", kind: "expense" },
  { name: "Assinaturas", icon: "repeat", color: "#06b6d4", kind: "expense" },
  { name: "Compras", icon: "shopping-bag", color: "#eab308", kind: "expense" },
  { name: "Salário", icon: "wallet", color: "#22c55e", kind: "income" },
  { name: "Outras Receitas", icon: "plus-circle", color: "#14b8a6", kind: "income" },
] as const;

export const auth = betterAuth({
  trustedOrigins: (request) => {
    const origins: string[] = [];
    if (process.env.BETTER_AUTH_URL) {
      origins.push(process.env.BETTER_AUTH_URL);
    }
    // Em ambiente local (dev), permite login pelo celular na mesma rede Wi-Fi (192.168.x.x, 10.x.x.x, *.local)
    if (process.env.NODE_ENV !== "production") {
      const origin = request?.headers.get("origin");
      if (
        origin &&
        /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|[a-z0-9-]+\.local)(:\d+)?$/i.test(
          origin
        )
      ) {
        origins.push(origin);
      }
    }
    return origins;
  },
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: schema.users,
      session: schema.sessions,
      account: schema.authAccounts,
      verification: schema.verifications,
    },
  }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          if (!isEmailAllowed(user.email)) {
            throw new APIError("FORBIDDEN", {
              message:
                "Este e-mail não está autorizado a acessar este ambiente do NossaGrana.",
            });
          }
          return { data: user };
        },
        after: async (user) => {
          // Garante que o primeiro usuário já nasce com um Workspace padrão + categorias BR
          const existingMembership = await db
            .select()
            .from(schema.workspaceMembers)
            .where(eq(schema.workspaceMembers.userId, user.id))
            .limit(1);

          if (existingMembership.length > 0) return;

          // Se já existe um workspace principal (ex: segundo membro do casal), podemos criar um próprio ou vincular por convite futuramente.
          // No MVP, cria um Workspace pessoal/casal pronto para usar:
          const slugBase = user.email
            .split("@")[0]
            .toLowerCase()
            .replace(/[^a-z0-9]/g, "-")
            .slice(0, 24);
          const slug = `${slugBase}-${Math.random().toString(36).slice(2, 6)}`;

          const [workspace] = await db
            .insert(schema.workspaces)
            .values({
              name: `NossaGrana — ${user.name.split(" ")[0]}`,
              slug,
              currency: "BRL",
            })
            .returning();

          await db.insert(schema.workspaceMembers).values({
            workspaceId: workspace.id,
            userId: user.id,
            role: "owner",
          });

          await db.insert(schema.categories).values(
            DEFAULT_CATEGORIES.map((cat) => ({
              workspaceId: workspace.id,
              name: cat.name,
              icon: cat.icon,
              color: cat.color,
              kind: cat.kind,
              isSystem: true,
            }))
          );
        },
      },
    },
  },
});
