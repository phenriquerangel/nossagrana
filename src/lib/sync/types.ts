export type AccountType = "checking" | "savings" | "credit_card" | "cash";
export type TransactionType = "expense" | "income" | "transfer" | "bill_payment";

export interface NormalizedAccount {
  externalId: string;
  name: string;
  institutionName: string;
  type: AccountType;
  balanceCents: number;
  creditLimitCents?: number | null;
  closingDay?: number | null;
  dueDay?: number | null;
}

export interface NormalizedTransaction {
  externalId: string;
  accountExternalId: string;
  rawDescription: string;
  cleanDescription?: string;
  amountCents: number; // sempre positivo; o sinal vem de `type`
  type: TransactionType;
  transactionDate: string; // YYYY-MM-DD
  billingMonth?: string; // YYYY-MM
  installmentNumber?: number | null;
  installmentTotal?: number | null;
  status?: "pending" | "posted";
  suggestedCategoryName?: string | null;
}

export interface BankSyncProvider {
  readonly providerName: "pluggy" | "ofx" | "mock";
  fetchAccounts(): Promise<NormalizedAccount[]>;
  fetchTransactions(accountExternalIds: string[]): Promise<NormalizedTransaction[]>;
}
