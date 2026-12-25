import type {
  PostingPrebuiltLine,
  PostingWarningCode,
} from '@/v2/core/flows/posting';
import {
  accountsOfRow,
  type ItemAccountRow,
} from './stock-ledger-lines.helper';

/**
 * Phần một dòng hóa đơn thay thế bù cho dòng phiếu nhập không hóa đơn (đã chuyển ngăn trong sổ kho thật).
 * `amount`: giá trị đã ghi ở sổ không hóa đơn lúc nhập (số lượng bù × đơn giá phiếu nhập).
 * `invoice_amount`: tiền trước thuế của dòng hóa đơn ứng với số lượng bù.
 */
export interface InvoiceOffsetRow extends ItemAccountRow {
  invoice_id: string;
  link_id: string;
  branch_id: string | null;
  amount: string | number | null;
  invoice_amount: string | number | null;
  /** Phần của `amount` ứng với hàng đã xuất khỏi ngăn không hóa đơn trước khi được bù. */
  issued_amount?: string | number | null;
  /** Đơn mua của phiếu nhập đã có phiếu chi: công nợ đã trả đang nằm ở sổ không hóa đơn. */
  paid?: boolean | null;
  /** Nhà cung cấp của phiếu nhập trong danh mục đối tác gốc. */
  partner_id: string | null;
}

export interface InvoiceOffsetContext {
  rows: InvoiceOffsetRow[];
  payableId: string;
  /** TK "Chuyển giữa sổ": cân hai sổ khi có phần bù rơi vào hàng đã xuất. */
  bookTransferId?: string | null;
}

export interface InvoiceOffsetParts {
  /** Phần tiền dòng hóa đơn vượt giá trị phiếu nhập, theo liên kết: rơi về tài khoản của quy tắc hóa đơn. */
  excessByLink: Map<string, number>;
  /** Tiền dòng hóa đơn ứng với số lượng bù (gồm cả phần vượt), theo liên kết. */
  coveredByLink: Map<string, number>;
  extraLines: PostingPrebuiltLine[];
  /** Có khi phần bù rơi vào hàng đã xuất: hai sổ lệch nhau, cần cân qua TK chuyển giữa sổ. */
  bookTransferAccountId: string | null;
  warnings: PostingWarningCode[];
  branchIds: string[];
}

const TOLERANCE = 0.005;

/**
 * Vế đảo ở sổ không hóa đơn của hóa đơn bù phiếu nhập: Có hàng tồn kho / Nợ 331 đúng số đã ghi lúc nhập.
 * Công nợ Y=0 đảo trên nhà cung cấp của phiếu nhập; khác bên xuất hóa đơn thì dòng mang đối tượng riêng
 * kèm cảnh báo. Vế Y=1 do các dòng của hóa đơn ghi như thường.
 * Hàng đã xuất trước khi được bù: phiếu xuất đã ghi Có hàng tồn ở sổ không hóa đơn, nên phần đó ghi Có hàng tồn
 * ở sổ có hóa đơn (hàng vừa vào sổ này theo hóa đơn rồi ra ngay). Hai sổ lệch nhau đúng phần đó, bước cân sổ
 * thêm cặp dòng chuyển giữa sổ.
 */
export function invoiceOffsetParts(
  reference: string,
  invoicePartnerId: string | null,
  context?: InvoiceOffsetContext,
): InvoiceOffsetParts {
  const parts: InvoiceOffsetParts = {
    excessByLink: new Map(),
    coveredByLink: new Map(),
    extraLines: [],
    warnings: [],
    branchIds: [],
    bookTransferAccountId: null,
  };
  if (!context?.rows.length) return parts;
  const warnings = new Set<PostingWarningCode>();
  const payable = new Map<string, number>();
  for (const row of context.rows) {
    const amount = Number(row.amount) || 0;
    if (amount <= 0) continue;
    const invoiceAmount = Number(row.invoice_amount) || 0;
    parts.coveredByLink.set(
      row.link_id,
      (parts.coveredByLink.get(row.link_id) ?? 0) + invoiceAmount,
    );
    if (invoiceAmount > amount + TOLERANCE) {
      parts.excessByLink.set(
        row.link_id,
        (parts.excessByLink.get(row.link_id) ?? 0) + invoiceAmount - amount,
      );
    } else if (invoiceAmount < amount - TOLERANCE) {
      warnings.add('OFFSET_BELOW_RECEIPT');
    }
    if (row.paid) warnings.add('OFFSET_RECEIPT_PAID');
    const issued = Math.min(amount, Number(row.issued_amount) || 0);
    const inStock = Math.round((amount - issued) * 100) / 100;
    const inventoryAccountId = accountsOfRow(row).inventoryAccountId;
    if (inStock > 0)
      parts.extraLines.push({
        side: 'CREDIT',
        accountId: inventoryAccountId,
        amount: inStock,
        description: `${reference} - Chuyển hàng nhập không hóa đơn sang sổ có hóa đơn`,
        invoiceFlag: 0,
      });
    if (issued > 0) {
      warnings.add('OFFSET_ISSUED');
      parts.bookTransferAccountId = context.bookTransferId ?? null;
      parts.extraLines.push({
        side: 'CREDIT',
        accountId: inventoryAccountId,
        amount: issued,
        description: `${reference} - Hàng đã xuất kho trước khi có hóa đơn`,
        invoiceFlag: 1,
      });
    }
    const other =
      row.partner_id && row.partner_id !== invoicePartnerId
        ? row.partner_id
        : '';
    if (other && invoicePartnerId) warnings.add('OFFSET_SUPPLIER_MISMATCH');
    payable.set(other, (payable.get(other) ?? 0) + amount);
    if (row.branch_id && !parts.branchIds.includes(row.branch_id))
      parts.branchIds.push(row.branch_id);
  }
  for (const [partnerId, amount] of payable) {
    parts.extraLines.push({
      side: 'DEBIT',
      accountId: context.payableId,
      amount: Math.round(amount * 100) / 100,
      description: `${reference} - Chuyển phải trả đã ghi lúc nhập kho sang sổ có hóa đơn`,
      invoiceFlag: 0,
      ...(partnerId && { partnerId }),
    });
  }
  parts.warnings = [...warnings];
  return parts;
}
