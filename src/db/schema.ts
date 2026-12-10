import {
  pgTable,
  uuid,
  text,
  timestamp,
  boolean,
  bigint,
  integer,
  varchar,
  date,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// ============================================================================
// 1. AUTHENTICATION (Better Auth tables)
// ============================================================================

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
});

export const authAccounts = pgTable("auth_accounts", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const verifications = pgTable("verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ============================================================================
// 2. MULTI-WORKSPACE (AWS Account ID style isolation)
// ============================================================================

export const workspaces = pgTable("workspaces", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  slug: varchar("slug", { length: 64 }).notNull().unique(),
  currency: varchar("currency", { length: 3 }).notNull().default("BRL"),
  sharedSplitLabel: varchar("shared_split_label", { length: 48 })
    .notNull()
    .default("Casa Rafa"),
  sharedSplitPercent: integer("shared_split_percent").notNull().default(30),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const workspaceMembers = pgTable(
  "workspace_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 16 }).notNull().default("member"), // 'owner' | 'member'
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("workspace_members_ws_user_idx").on(
      table.workspaceId,
      table.userId
    ),
  ]
);

export const workspaceIntegrations = pgTable(
  "workspace_integrations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    provider: varchar("provider", { length: 32 }).notNull(), // 'pluggy' | 'gemini'
    encryptedPayload: text("encrypted_payload").notNull(),
    iv: text("iv").notNull(),
    authTag: text("auth_tag").notNull(),
    isEnabled: boolean("is_enabled").notNull().default(true),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("workspace_integrations_ws_provider_idx").on(
      table.workspaceId,
      table.provider
    ),
  ]
);

// ============================================================================
// 3. FINANCIAL DOMAIN (All strictly scoped by workspaceId)
// ============================================================================

export const syncConnections = pgTable(
  "sync_connections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    provider: varchar("provider", { length: 24 }).notNull(), // 'pluggy' | 'ofx' | 'mock' | 'manual'
    externalItemId: text("external_item_id"),
    institutionName: text("institution_name").notNull(),
    status: varchar("status", { length: 24 }).notNull().default("active"), // 'active' | 'needs_reauth' | 'error'
    lastSyncedAt: timestamp("last_synced_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("sync_connections_ws_idx").on(table.workspaceId)]
);

export const bankAccounts = pgTable(
  "bank_accounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id").references(() => syncConnections.id, {
      onDelete: "set null",
    }),
    ownerUserId: text("owner_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    externalId: text("external_id"),
    name: text("name").notNull(),
    institutionName: text("institution_name").notNull(),
    type: varchar("type", { length: 24 }).notNull(), // 'checking' | 'savings' | 'credit_card' | 'cash'
    balanceCents: bigint("balance_cents", { mode: "number" })
      .notNull()
      .default(0),
    creditLimitCents: bigint("credit_limit_cents", { mode: "number" }),
    closingDay: integer("closing_day"),
    dueDay: integer("due_day"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("bank_accounts_ws_idx").on(table.workspaceId)]
);

export const creditCardBills = pgTable(
  "credit_card_bills",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    bankAccountId: uuid("bank_account_id")
      .notNull()
      .references(() => bankAccounts.id, { onDelete: "cascade" }),
    billingMonth: varchar("billing_month", { length: 7 }).notNull(), // 'YYYY-MM'
    closingDate: date("closing_date").notNull(),
    dueDate: date("due_date").notNull(),
    totalCents: bigint("total_cents", { mode: "number" }).notNull().default(0),
    status: varchar("status", { length: 16 }).notNull().default("open"), // 'open' | 'closed' | 'paid'
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("cc_bills_account_month_idx").on(
      table.bankAccountId,
      table.billingMonth
    ),
    index("cc_bills_ws_month_idx").on(table.workspaceId, table.billingMonth),
  ]
);

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    icon: varchar("icon", { length: 48 }).notNull().default("tag"),
    color: varchar("color", { length: 16 }).notNull().default("#6366f1"),
    kind: varchar("kind", { length: 16 }).notNull().default("expense"), // 'expense' | 'income'
    isSystem: boolean("is_system").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("categories_ws_idx").on(table.workspaceId)]
);

export const transactions = pgTable(
  "transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    bankAccountId: uuid("bank_account_id")
      .notNull()
      .references(() => bankAccounts.id, { onDelete: "cascade" }),
    billId: uuid("bill_id").references(() => creditCardBills.id, {
      onDelete: "set null",
    }),
    categoryId: uuid("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    provider: varchar("provider", { length: 24 }).notNull().default("manual"),
    externalId: text("external_id"),
    rawDescription: text("raw_description").notNull(),
    cleanDescription: text("clean_description").notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    type: varchar("type", { length: 24 }).notNull(), // 'expense' | 'income' | 'transfer' | 'bill_payment'
    transactionDate: date("transaction_date").notNull(),
    billingMonth: varchar("billing_month", { length: 7 }).notNull(), // 'YYYY-MM' (regime de caixa/fatura)
    installmentNumber: integer("installment_number"),
    installmentTotal: integer("installment_total"),
    status: varchar("status", { length: 16 }).notNull().default("posted"), // 'pending' | 'posted'
    categorizedBy: varchar("categorized_by", { length: 16 })
      .notNull()
      .default("none"), // 'rule' | 'gemini' | 'manual' | 'none'
    linkedTransferId: uuid("linked_transfer_id"),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("tx_dedup_ws_provider_ext_idx")
      .on(table.workspaceId, table.provider, table.externalId)
      .where(sql`${table.externalId} IS NOT NULL`),
    index("tx_ws_billing_month_idx").on(table.workspaceId, table.billingMonth),
    index("tx_ws_date_idx").on(table.workspaceId, table.transactionDate),
  ]
);

export const categorizationRules = pgTable(
  "categorization_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    matchPattern: text("match_pattern").notNull(),
    matchType: varchar("match_type", { length: 16 }).notNull().default("contains"), // 'contains' | 'regex' | 'exact'
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    cleanNameOverride: text("clean_name_override"),
    priority: integer("priority").notNull().default(100),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("cat_rules_ws_idx").on(table.workspaceId)]
);

export const budgets = pgTable(
  "budgets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    month: varchar("month", { length: 7 }).notNull(), // 'YYYY-MM'
    limitCents: bigint("limit_cents", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("budgets_ws_cat_month_idx").on(
      table.workspaceId,
      table.categoryId,
      table.month
    ),
  ]
);

export const monthlyPlanItems = pgTable(
  "monthly_plan_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    month: varchar("month", { length: 7 }).notNull(), // 'YYYY-MM'
    kind: varchar("kind", { length: 24 }).notNull(), // 'income' | 'fixed_expense' | 'variable_expense' | 'receivable'
    name: text("name").notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull().default(0),
    isShared: boolean("is_shared").notNull().default(false),
    isSettled: boolean("is_settled").notNull().default(false),
    notes: text("notes"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("monthly_plan_ws_month_idx").on(table.workspaceId, table.month),
  ]
);
