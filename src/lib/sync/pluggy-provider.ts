import type {
  AccountType,
  BankSyncProvider,
  NormalizedAccount,
  NormalizedTransaction,
  TransactionType,
} from "./types";
import { cleanMerchantDescription, parseInstallment } from "./ofx-parser";

const PLUGGY_API_BASE = "https://api.pluggy.ai";

export interface PluggyCredentials {
  clientId: string;
  clientSecret: string;
  itemIds: string[];
}

interface PluggyAccountResponse {
  id: string;
  itemId: string;
  type: "BANK" | "CREDIT";
  subtype?: string;
  name: string;
  balance: number;
  currencyCode?: string;
  bankData?: {
    transferNumber?: string;
  };
  creditData?: {
    creditLimit?: number | null;
    balanceCloseDate?: string | null;
    balanceDueDate?: string | null;
  };
}

interface PluggyTransactionResponse {
  id: string;
  accountId: string;
  description: string;
  descriptionRaw?: string | null;
  amount: number;
  date: string; // ISO string
  type: "DEBIT" | "CREDIT";
  status?: "PENDING" | "POSTED";
  creditCardMetadata?: {
    installmentNumber?: number | null;
    totalInstallments?: number | null;
  } | null;
}

function extractDayFromIso(iso?: string | null): number | null {
  if (!iso) return null;
  const m = iso.match(/^\d{4}-\d{2}-(\d{2})/);
  return m ? Number.parseInt(m[1], 10) : null;
}

/**
 * Adapter oficial para consumir contas e transações via API da Pluggy / Meu Pluggy.
 */
export class PluggyBankProvider implements BankSyncProvider {
  readonly providerName = "pluggy" as const;
  private apiKey: string | null = null;
  private accountTypeById = new Map<string, AccountType>();

  constructor(private readonly credentials: PluggyCredentials) {}

  private async authenticate(): Promise<string> {
    if (this.apiKey) return this.apiKey;

    const res = await fetch(`${PLUGGY_API_BASE}/auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clientId: this.credentials.clientId,
        clientSecret: this.credentials.clientSecret,
      }),
      cache: "no-store",
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(
        `Falha ao autenticar na Pluggy (${res.status}): ${detail.slice(0, 140)}`
      );
    }

    const data = (await res.json()) as { apiKey?: string };
    if (!data.apiKey) {
      throw new Error("A API da Pluggy não retornou uma apiKey válida.");
    }

    this.apiKey = data.apiKey;
    return this.apiKey;
  }

  private async fetchItemName(apiKey: string, itemId: string): Promise<string> {
    try {
      const res = await fetch(`${PLUGGY_API_BASE}/items/${encodeURIComponent(itemId)}`, {
        headers: { "X-API-KEY": apiKey },
        cache: "no-store",
      });
      if (!res.ok) return "Banco (Open Finance)";
      const data = (await res.json()) as {
        connector?: { name?: string };
      };
      return data.connector?.name || "Banco (Open Finance)";
    } catch {
      return "Banco (Open Finance)";
    }
  }

  async fetchAccounts(): Promise<NormalizedAccount[]> {
    const apiKey = await this.authenticate();
    const accounts: NormalizedAccount[] = [];

    for (const rawItemId of this.credentials.itemIds) {
      const itemId = rawItemId.trim();
      if (!itemId) continue;

      const institutionName = await this.fetchItemName(apiKey, itemId);

      const res = await fetch(
        `${PLUGGY_API_BASE}/accounts?itemId=${encodeURIComponent(itemId)}`,
        {
          headers: { "X-API-KEY": apiKey },
          cache: "no-store",
        }
      );

      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        throw new Error(
          `Erro ao buscar contas do item ${itemId} (${res.status}): ${detail.slice(0, 120)}`
        );
      }

      const data = (await res.json()) as { results?: PluggyAccountResponse[] };

      for (const acc of data.results ?? []) {
        let mappedType: AccountType = "checking";
        if (acc.type === "CREDIT") {
          mappedType = "credit_card";
        } else if (acc.subtype?.toUpperCase().includes("SAVINGS")) {
          mappedType = "savings";
        }

        this.accountTypeById.set(acc.id, mappedType);

        accounts.push({
          externalId: acc.id,
          name: acc.name || institutionName,
          institutionName,
          type: mappedType,
          balanceCents: Math.round((acc.balance ?? 0) * 100),
          creditLimitCents:
            acc.creditData?.creditLimit != null
              ? Math.round(acc.creditData.creditLimit * 100)
              : null,
          closingDay: extractDayFromIso(acc.creditData?.balanceCloseDate),
          dueDay: extractDayFromIso(acc.creditData?.balanceDueDate),
        });
      }
    }

    return accounts;
  }

  async fetchTransactions(
    accountExternalIds: string[]
  ): Promise<NormalizedTransaction[]> {
    const apiKey = await this.authenticate();
    const allTxs: NormalizedTransaction[] = [];

    // Busca últimos 90 dias por padrão
    const fromDate = new Date();
    fromDate.setDate(fromDate.getDate() - 90);
    const fromISO = fromDate.toISOString().slice(0, 10);

    for (const accountId of accountExternalIds) {
      const url = `${PLUGGY_API_BASE}/transactions?accountId=${encodeURIComponent(
        accountId
      )}&from=${fromISO}&pageSize=500`;

      const res = await fetch(url, {
        headers: { "X-API-KEY": apiKey },
        cache: "no-store",
      });

      if (!res.ok) continue;

      const data = (await res.json()) as {
        results?: PluggyTransactionResponse[];
      };

      const accType = this.accountTypeById.get(accountId) ?? "checking";

      for (const tx of data.results ?? []) {
        const rawDesc = tx.descriptionRaw || tx.description || "Transação";
        const amountCents = Math.round(Math.abs(tx.amount) * 100);
        if (amountCents === 0) continue;

        // Na Pluggy: em conta corrente, DEBIT/amount<0 é saída (expense) e CREDIT/amount>0 é entrada (income).
        // Em cartão de crédito, compras vêm como DEBIT (ou amount > 0 dependendo do conector) e estornos/pagamentos como CREDIT.
        let type: TransactionType = "expense";
        if (accType === "credit_card") {
          type = tx.type === "CREDIT" ? "income" : "expense";
        } else {
          type = tx.type === "CREDIT" || tx.amount > 0 ? "income" : "expense";
        }

        const parsedFallback = parseInstallment(rawDesc);
        const installmentNumber =
          tx.creditCardMetadata?.installmentNumber ??
          parsedFallback.installmentNumber;
        const installmentTotal =
          tx.creditCardMetadata?.totalInstallments ??
          parsedFallback.installmentTotal;

        allTxs.push({
          externalId: tx.id,
          accountExternalId: accountId,
          rawDescription: rawDesc,
          cleanDescription: cleanMerchantDescription(tx.description || rawDesc),
          amountCents,
          type,
          transactionDate: tx.date.slice(0, 10),
          installmentNumber,
          installmentTotal,
          status: tx.status === "PENDING" ? "pending" : "posted",
        });
      }
    }

    return allTxs;
  }
}
