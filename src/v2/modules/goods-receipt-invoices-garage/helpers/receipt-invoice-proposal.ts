import { aliasOf } from '@/v2/modules/inventory-movements-garage-invoice-ledger/services/invoice-item-match.service';
import {
  AUTO_MATCH_PRICE_TOLERANCE,
  priceDiffRatio,
} from './receipt-invoice-match.planner';

const EPS = 0.0005;
const round3 = (value: number) => Math.round(value * 1000) / 1000;
const sameQty = (a: number, b: number) => Math.abs(a - b) < EPS;
const sameCode = (a: string, b: string) => a.toUpperCase() === b.toUpperCase();

/** Món trên phiếu nhập còn chờ hóa đơn. */
export interface ProposalReceiptLine {
  lineId: string;
  itemCode: string;
  itemName: string;
  openQty: number;
  unitCost: number;
}

/** Dòng hóa đơn mua còn số chưa khớp. */
export interface ProposalInvoiceLine {
  invoiceItemId: string;
  /** Mã hàng đã gắn; dòng chưa gắn thì `null`. */
  itemCode: string | null;
  /** Mã suy ra từ mã trên hóa đơn hoặc tên đã học, chỉ dùng khi chưa gắn mã. */
  knownCode: string | null;
  name: string | null;
  openQty: number;
  unitPrice: number;
}

/** Vì sao hai dòng được xếp với nhau: cùng mã, tên đã học, trùng tên, hoặc trùng số lượng và đơn giá. */
export type ProposalReason = 'CODE' | 'LEARNED' | 'NAME' | 'QTY_PRICE';

export interface ProposedLine {
  receiptLineId: string;
  invoiceItemId: string;
  qty: number;
  reason: ProposalReason;
}

const samePrice = (
  invoice: ProposalInvoiceLine,
  receipt: ProposalReceiptLine,
): boolean => {
  const diff = priceDiffRatio(invoice.unitPrice, receipt.unitCost);
  return diff !== null && Math.abs(diff) <= AUTO_MATCH_PRICE_TOLERANCE + 1e-9;
};

/**
 * Xếp sẵn các món của phiếu nhập với các dòng của một hóa đơn để kế toán xem lại. Đi từ dấu hiệu chắc nhất tới yếu
 * nhất. Tên trùng nhiều dòng, hoặc số lượng và đơn giá không chỉ ra đúng một cặp, thì để trống cho kế toán chọn.
 */
export function proposeInvoiceLines(
  receipts: ProposalReceiptLine[],
  invoices: ProposalInvoiceLine[],
): ProposedLine[] {
  const left = new Map(invoices.map((row) => [row.invoiceItemId, row.openQty]));
  // Dòng chưa gắn mã đã xếp cho một món thì chỉ còn dùng được cho món cùng mã.
  const taken = new Map<string, string>();
  const proposed = new Map<string, ProposedLine>();

  const usable = (
    invoice: ProposalInvoiceLine,
    receipt: ProposalReceiptLine,
  ) => {
    const code = invoice.itemCode ?? taken.get(invoice.invoiceItemId);
    return (
      (left.get(invoice.invoiceItemId) ?? 0) > EPS &&
      (!code || sameCode(code, receipt.itemCode))
    );
  };
  const take = (
    receipt: ProposalReceiptLine,
    invoice: ProposalInvoiceLine,
    reason: ProposalReason,
  ) => {
    const open = left.get(invoice.invoiceItemId) ?? 0;
    const qty = round3(Math.min(open, receipt.openQty));
    left.set(invoice.invoiceItemId, round3(open - qty));
    taken.set(invoice.invoiceItemId, receipt.itemCode);
    proposed.set(receipt.lineId, {
      receiptLineId: receipt.lineId,
      invoiceItemId: invoice.invoiceItemId,
      qty,
      reason,
    });
  };
  const waiting = () =>
    receipts.filter((row) => row.openQty > EPS && !proposed.has(row.lineId));

  const byCode: [ProposalReason, 'itemCode' | 'knownCode'][] = [
    ['CODE', 'itemCode'],
    ['LEARNED', 'knownCode'],
  ];
  for (const [reason, field] of byCode) {
    // Đúng số lượng trước, để hai món cùng mã không lấy nhầm dòng của nhau.
    for (const exact of [true, false]) {
      for (const receipt of waiting()) {
        const found = invoices.find((invoice) => {
          const code = invoice[field];
          return (
            !!code &&
            sameCode(code, receipt.itemCode) &&
            usable(invoice, receipt) &&
            (!exact ||
              sameQty(left.get(invoice.invoiceItemId)!, receipt.openQty))
          );
        });
        if (found) take(receipt, found, reason);
      }
    }
  }

  const unknown = (invoice: ProposalInvoiceLine) =>
    !invoice.itemCode &&
    !invoice.knownCode &&
    !taken.has(invoice.invoiceItemId);
  const unique = (
    reason: ProposalReason,
    fits: (
      invoice: ProposalInvoiceLine,
      receipt: ProposalReceiptLine,
    ) => boolean,
  ) => {
    const lines = invoices.filter(unknown);
    const pairs = waiting().flatMap((receipt) =>
      lines
        .filter((invoice) => usable(invoice, receipt) && fits(invoice, receipt))
        .map((invoice) => ({ invoice, receipt })),
    );
    for (const { invoice, receipt } of pairs) {
      const alone = pairs.every(
        (other) =>
          (other.invoice !== invoice && other.receipt !== receipt) ||
          (other.invoice === invoice && other.receipt === receipt),
      );
      if (alone) take(receipt, invoice, reason);
    }
  };
  unique('NAME', (invoice, receipt) => {
    const name = aliasOf(invoice.name);
    return !!name && name === aliasOf(receipt.itemName);
  });
  unique(
    'QTY_PRICE',
    (invoice, receipt) =>
      sameQty(invoice.openQty, receipt.openQty) && samePrice(invoice, receipt),
  );
  return receipts.flatMap((row) => proposed.get(row.lineId) ?? []);
}
