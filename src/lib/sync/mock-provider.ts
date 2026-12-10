import type {
  BankSyncProvider,
  NormalizedAccount,
  NormalizedTransaction,
} from "./types";

function getCurrentYearMonth(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function dateInMonth(ym: string, day: number): string {
  return `${ym}-${String(day).padStart(2, "0")}`;
}

/**
 * Provider Mock realista brasileiro para desenvolver e validar todo o fluxo
 * (deduplicação, transferências internas, pagamento de fatura e parcelas futuras)
 * antes de plugar as credenciais reais do Meu Pluggy.
 */
export class MockBankProvider implements BankSyncProvider {
  readonly providerName = "mock" as const;

  async fetchAccounts(): Promise<NormalizedAccount[]> {
    return [
      {
        externalId: "mock-nu-checking",
        name: "Conta Nubank",
        institutionName: "Nubank",
        type: "checking",
        balanceCents: 842550, // R$ 8.425,50
      },
      {
        externalId: "mock-itau-checking",
        name: "Conta Itaú",
        institutionName: "Itaú",
        type: "checking",
        balanceCents: 419000, // R$ 4.190,00
      },
      {
        externalId: "mock-nu-card",
        name: "Nubank Ultravioleta",
        institutionName: "Nubank",
        type: "credit_card",
        balanceCents: -348900,
        creditLimitCents: 1800000, // R$ 18.000,00
        closingDay: 25,
        dueDay: 2,
      },
      {
        externalId: "mock-itau-card",
        name: "Itaú Black",
        institutionName: "Itaú",
        type: "credit_card",
        balanceCents: -162000,
        creditLimitCents: 1500000, // R$ 15.000,00
        closingDay: 18,
        dueDay: 26,
      },
    ];
  }

  async fetchTransactions(): Promise<NormalizedTransaction[]> {
    const ym = getCurrentYearMonth();

    return [
      // Receitas
      {
        externalId: `mock-tx-${ym}-01`,
        accountExternalId: "mock-nu-checking",
        rawDescription: "PIX RECEBIDO - SALARIO EMPRESA TECH LTDA",
        cleanDescription: "Salário Empresa Tech",
        amountCents: 950000,
        type: "income",
        transactionDate: dateInMonth(ym, 1),
        billingMonth: ym,
        suggestedCategoryName: "Salário",
      },
      {
        externalId: `mock-tx-${ym}-02`,
        accountExternalId: "mock-itau-checking",
        rawDescription: "TED RECEBIDA - SALARIO PARCEIRA",
        cleanDescription: "Salário (Conta Itaú)",
        amountCents: 720000,
        type: "income",
        transactionDate: dateInMonth(ym, 2),
        billingMonth: ym,
        suggestedCategoryName: "Salário",
      },

      // Transferência interna entre contas do casal (mesmo valor, mesmo dia -> motor detecta!)
      {
        externalId: `mock-tx-${ym}-03`,
        accountExternalId: "mock-nu-checking",
        rawDescription: "PIX ENVIADO - CONTA ITAU PROPRIA",
        cleanDescription: "Transferência para Itaú",
        amountCents: 150000,
        type: "expense",
        transactionDate: dateInMonth(ym, 3),
        billingMonth: ym,
      },
      {
        externalId: `mock-tx-${ym}-04`,
        accountExternalId: "mock-itau-checking",
        rawDescription: "PIX RECEBIDO - CONTA NUBANK PROPRIA",
        cleanDescription: "Transferência recebida Nubank",
        amountCents: 150000,
        type: "income",
        transactionDate: dateInMonth(ym, 3),
        billingMonth: ym,
      },

      // Pagamento de fatura (motor marca como bill_payment para não contar em dobro!)
      {
        externalId: `mock-tx-${ym}-05`,
        accountExternalId: "mock-nu-checking",
        rawDescription: "PAGAMENTO DE FATURA CARTAO NUBANK",
        cleanDescription: "Pagamento Fatura Nubank",
        amountCents: 285000,
        type: "expense",
        transactionDate: dateInMonth(ym, 4),
        billingMonth: ym,
      },

      // Despesas em Conta (Pix / Débito)
      {
        externalId: `mock-tx-${ym}-06`,
        accountExternalId: "mock-itau-checking",
        rawDescription: "BOLETO CONDOMINIO RESIDENCIAL",
        cleanDescription: "Condomínio Residencial",
        amountCents: 118000,
        type: "expense",
        transactionDate: dateInMonth(ym, 5),
        billingMonth: ym,
        suggestedCategoryName: "Moradia",
      },
      {
        externalId: `mock-tx-${ym}-07`,
        accountExternalId: "mock-nu-checking",
        rawDescription: "PIX ENVIADO - ENEL ENERGIA ELETRICA",
        cleanDescription: "Energia Elétrica (Enel)",
        amountCents: 26480,
        type: "expense",
        transactionDate: dateInMonth(ym, 6),
        billingMonth: ym,
        suggestedCategoryName: "Moradia",
      },

      // Cartão Nubank Ultravioleta (inclui parceladas + nomes de maquininha!)
      {
        externalId: `mock-tx-${ym}-08`,
        accountExternalId: "mock-nu-card",
        rawDescription: "MERCADOLIVRE *SMARTTV 3/12",
        cleanDescription: "Mercado Livre — Smart TV",
        amountCents: 31500, // R$ 315,00/mês
        type: "expense",
        transactionDate: dateInMonth(ym, 2),
        billingMonth: ym,
        installmentNumber: 3,
        installmentTotal: 12,
        suggestedCategoryName: "Compras",
      },
      {
        externalId: `mock-tx-${ym}-09`,
        accountExternalId: "mock-nu-card",
        rawDescription: "PG *IFOOD RESTAURANTES",
        cleanDescription: "iFood",
        amountCents: 14290,
        type: "expense",
        transactionDate: dateInMonth(ym, 4),
        billingMonth: ym,
        suggestedCategoryName: "Alimentação",
      },
      {
        externalId: `mock-tx-${ym}-10`,
        accountExternalId: "mock-nu-card",
        rawDescription: "SUPERMERCADO CARREFOUR EXPRESS",
        cleanDescription: "Carrefour Express",
        amountCents: 68450,
        type: "expense",
        transactionDate: dateInMonth(ym, 5),
        billingMonth: ym,
        suggestedCategoryName: "Mercado",
      },
      {
        externalId: `mock-tx-${ym}-11`,
        accountExternalId: "mock-nu-card",
        rawDescription: "UBER *TRIP HELP.UBER.COM",
        cleanDescription: "Uber",
        amountCents: 5840,
        type: "expense",
        transactionDate: dateInMonth(ym, 6),
        billingMonth: ym,
        suggestedCategoryName: "Transporte",
      },
      {
        externalId: `mock-tx-${ym}-12`,
        accountExternalId: "mock-nu-card",
        rawDescription: "SPOTIFY FAMILIA BR",
        cleanDescription: "Spotify Família",
        amountCents: 3490,
        type: "expense",
        transactionDate: dateInMonth(ym, 7),
        billingMonth: ym,
        suggestedCategoryName: "Assinaturas",
      },
      {
        externalId: `mock-tx-${ym}-13`,
        accountExternalId: "mock-nu-card",
        rawDescription: "PASSAGEM LATAM AIRLINES 2/6",
        cleanDescription: "LATAM Airlines",
        amountCents: 48000, // R$ 480,00/mês
        type: "expense",
        transactionDate: dateInMonth(ym, 7),
        billingMonth: ym,
        installmentNumber: 2,
        installmentTotal: 6,
        suggestedCategoryName: "Lazer",
      },

      // Cartão Itaú Black (inclui parcelada + farmácia)
      {
        externalId: `mock-tx-${ym}-14`,
        accountExternalId: "mock-itau-card",
        rawDescription: "DROGASIL FARMACIA FILIAL 104",
        cleanDescription: "Drogasil",
        amountCents: 18990,
        type: "expense",
        transactionDate: dateInMonth(ym, 4),
        billingMonth: ym,
        suggestedCategoryName: "Saúde",
      },
      {
        externalId: `mock-tx-${ym}-15`,
        accountExternalId: "mock-itau-card",
        rawDescription: "AMAZON BR *NOTEBOOK 5/10",
        cleanDescription: "Amazon Brasil — Notebook",
        amountCents: 54990, // R$ 549,90/mês
        type: "expense",
        transactionDate: dateInMonth(ym, 3),
        billingMonth: ym,
        installmentNumber: 5,
        installmentTotal: 10,
        suggestedCategoryName: "Compras",
      },
      {
        externalId: `mock-tx-${ym}-16`,
        accountExternalId: "mock-itau-card",
        rawDescription: "POSTO IPIRANGA SHELL BOX",
        cleanDescription: "Posto Ipiranga",
        amountCents: 26500,
        type: "expense",
        transactionDate: dateInMonth(ym, 8),
        billingMonth: ym,
        suggestedCategoryName: "Transporte",
      },
    ];
  }
}
