import crypto from "crypto";
import type { NormalizedTransaction } from "./types";

/**
 * Extrai informações de parcela de descrições brasileiras comuns:
 * Ex: "MERCADOLIVRE *TV 3/12", "LOJA X PARC 02/06", "AMAZON (4/10)"
 */
export function parseInstallment(description: string): {
  installmentNumber: number | null;
  installmentTotal: number | null;
} {
  const match = description.match(/(?:parc(?:ela)?\.?\s*|\(|\s)(\d{1,2})\s*\/\s*(\d{1,2})(?:\)|\s|$)/i);
  if (!match) return { installmentNumber: null, installmentTotal: null };

  const num = Number.parseInt(match[1], 10);
  const total = Number.parseInt(match[2], 10);

  if (num >= 1 && total >= 2 && total <= 48 && num <= total) {
    return { installmentNumber: num, installmentTotal: total };
  }
  return { installmentNumber: null, installmentTotal: null };
}

/**
 * Limpa prefixos comuns de maquininhas brasileiras para exibição legível.
 */
export function cleanMerchantDescription(raw: string): string {
  return raw
    .replace(/^(PG\s*\*|PAG\*|MP\s*\*|MERCADOPAGO\*|IFD\*|UBER\s*\*|PIX\s+(ENVIADO|RECEBIDO)\s*[-:]?\s*)/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parser OFX compatível com bancos brasileiros (Nubank, Itaú, Bradesco, Inter, BB, Santander).
 */
export function parseOfxContent(
  content: string,
  accountExternalId: string
): NormalizedTransaction[] {
  const transactions: NormalizedTransaction[] = [];
  const blocks = content.split(/<STMTTRN>/i).slice(1);

  for (const block of blocks) {
    const endIdx = block.search(/<\/STMTTRN>/i);
    const body = endIdx >= 0 ? block.slice(0, endIdx) : block;

    const getTag = (tag: string): string => {
      const regex = new RegExp(`<${tag}>([^<\\r\\n]+)`, "i");
      const m = body.match(regex);
      return m ? m[1].trim() : "";
    };

    const dtPosted = getTag("DTPOSTED"); // ex: 20261205120000[-3:GMT]
    const trnAmt = getTag("TRNAMT").replace(",", ".");
    const fitId = getTag("FITID");
    const memo = getTag("MEMO") || getTag("NAME") || "Transação sem descrição";

    const amountFloat = Number.parseFloat(trnAmt);
    if (Number.isNaN(amountFloat) || amountFloat === 0) continue;

    const dateMatch = dtPosted.match(/^(\d{4})(\d{2})(\d{2})/);
    const transactionDate = dateMatch
      ? `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`
      : new Date().toISOString().slice(0, 10);

    const amountCents = Math.round(Math.abs(amountFloat) * 100);
    const type = amountFloat < 0 ? "expense" : "income";
    const { installmentNumber, installmentTotal } = parseInstallment(memo);

    const externalId =
      fitId ||
      crypto
        .createHash("sha256")
        .update(`${accountExternalId}|${transactionDate}|${amountCents}|${memo}`)
        .digest("hex")
        .slice(0, 24);

    transactions.push({
      externalId,
      accountExternalId,
      rawDescription: memo,
      cleanDescription: cleanMerchantDescription(memo),
      amountCents,
      type,
      transactionDate,
      billingMonth: transactionDate.slice(0, 7),
      installmentNumber,
      installmentTotal,
      status: "posted",
    });
  }

  return transactions;
}

/**
 * Parser CSV simples (espera colunas como: data, descricao/title, valor/amount).
 */
export function parseCsvContent(
  content: string,
  accountExternalId: string
): NormalizedTransaction[] {
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) return [];

  const sep = lines[0].includes(";") ? ";" : ",";
  const headers = lines[0]
    .toLowerCase()
    .split(sep)
    .map((h) => h.replace(/["']/g, "").trim());

  const dateIdx = headers.findIndex((h) =>
    ["date", "data", "dt", "lancamento"].some((k) => h.includes(k))
  );
  const descIdx = headers.findIndex((h) =>
    ["desc", "title", "titulo", "historico", "estabelecimento", "memo"].some(
      (k) => h.includes(k)
    )
  );
  const amtIdx = headers.findIndex((h) =>
    ["amount", "valor", "quantia", "value"].some((k) => h.includes(k))
  );

  if (dateIdx < 0 || descIdx < 0 || amtIdx < 0) return [];

  const transactions: NormalizedTransaction[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(sep).map((c) => c.replace(/^"|"$/g, "").trim());
    const rawDate = cols[dateIdx] ?? "";
    const rawDesc = cols[descIdx] ?? "";
    const rawAmt = cols[amtIdx] ?? "";

    if (!rawDate || !rawDesc || !rawAmt) continue;

    // Aceita YYYY-MM-DD ou DD/MM/YYYY
    let transactionDate = rawDate;
    const brDate = rawDate.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (brDate) {
      transactionDate = `${brDate[3]}-${brDate[2]}-${brDate[1]}`;
    }

    // Normaliza R$ 1.234,56 ou -123.45
    let cleanedAmt = rawAmt.replace(/[R$\s]/g, "");
    if (cleanedAmt.includes(",") && cleanedAmt.includes(".")) {
      cleanedAmt = cleanedAmt.replace(/\./g, "").replace(",", ".");
    } else if (cleanedAmt.includes(",")) {
      cleanedAmt = cleanedAmt.replace(",", ".");
    }

    const amountFloat = Number.parseFloat(cleanedAmt);
    if (Number.isNaN(amountFloat) || amountFloat === 0) continue;

    const amountCents = Math.round(Math.abs(amountFloat) * 100);
    const type = amountFloat < 0 ? "expense" : "income";
    const { installmentNumber, installmentTotal } = parseInstallment(rawDesc);

    const externalId = crypto
      .createHash("sha256")
      .update(`${accountExternalId}|${transactionDate}|${amountCents}|${rawDesc}|${i}`)
      .digest("hex")
      .slice(0, 24);

    transactions.push({
      externalId,
      accountExternalId,
      rawDescription: rawDesc,
      cleanDescription: cleanMerchantDescription(rawDesc),
      amountCents,
      type,
      transactionDate,
      billingMonth: transactionDate.slice(0, 7),
      installmentNumber,
      installmentTotal,
      status: "posted",
    });
  }

  return transactions;
}
