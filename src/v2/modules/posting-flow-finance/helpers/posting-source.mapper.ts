import type {
  PostingDirection,
  PostingSettlement,
  PostingSource,
} from '@/v2/core/flows/posting';

export interface InvoiceSourceRow {
  id: string;
  direction: PostingDirection;
  invoice_no: string;
  serial_no: string | null;
  invoice_date: string;
  description: string | null;
  seller_name: string | null;
  buyer_name: string | null;
  total_amount: string | number;
  pre_vat_amount: string | number | null;
  vat_amount: string | number | null;
  branch_ids: string[] | null;
  branch_id: string | null;
  category_code: string | null;
}

export interface CashflowSourceRow {
  id: string;
  source_type: 'BANK' | 'CASH';
  voucher_type: 'RECEIPT' | 'PAYMENT';
  voucher_code: string;
  trans_date: string;
  document_date: string | null;
  amount: string | number;
  note: string | null;
  description: string | null;
  reference_number: string | null;
  correspondent_name: string | null;
  partner_name: string | null;
  classification: string | null;
  purpose: string | null;
  money_account_id: string | null;
  branch_ids: string[] | null;
  branch_id: string | null;
  /** `null`: phiếu chưa chọn có hay không hóa đơn. */
  has_invoice?: boolean | null;
}

const branchesOf = (row: {
  branch_ids: string[] | null;
  branch_id: string | null;
}): string[] =>
  row.branch_ids?.length
    ? row.branch_ids
    : row.branch_id
      ? [row.branch_id]
      : [];

export const invoiceRefOf = (row: {
  invoice_no: string;
  serial_no: string | null;
}): string =>
  row.serial_no ? `${row.invoice_no}-${row.serial_no}` : row.invoice_no;

export function toInvoiceSource(row: InvoiceSourceRow): PostingSource {
  const reference = invoiceRefOf(row);
  return {
    sourceType: 'INVOICE',
    sourceId: row.id,
    scope: 'INVOICE',
    direction: row.direction,
    classificationCode: row.category_code,
    total: Number(row.total_amount) || 0,
    preVat: Number(row.pre_vat_amount) || 0,
    vat: Number(row.vat_amount) || 0,
    moneyAccountId: null,
    settlements: [],
    date: row.invoice_date,
    documentDate: row.invoice_date,
    description: `${reference}_${row.description || `Hạch toán hóa đơn ${row.invoice_no}`}`,
    subjectName:
      (row.direction === 'IN' ? row.seller_name : row.buyer_name)?.trim() ||
      null,
    reference,
    branchIds: branchesOf(row),
    // Phân hệ hóa đơn: luôn là giao dịch có hóa đơn.
    invoiceFlag: 1,
  };
}

export function toCashflowSource(
  row: CashflowSourceRow,
  settlements: PostingSettlement[],
): PostingSource {
  const amount = Number(row.amount) || 0;
  return {
    sourceType: row.source_type,
    sourceId: row.id,
    scope: 'CASHFLOW',
    direction: row.voucher_type === 'RECEIPT' ? 'IN' : 'OUT',
    classificationCode:
      row.classification && row.purpose
        ? `${row.classification}:${row.purpose}`
        : null,
    total: amount,
    preVat: amount,
    vat: 0,
    moneyAccountId: row.money_account_id,
    settlements,
    date: row.trans_date,
    documentDate: row.document_date,
    description:
      row.note || row.description || row.reference_number || row.voucher_code,
    subjectName: row.correspondent_name || row.partner_name || null,
    reference: row.reference_number || row.voucher_code,
    branchIds: branchesOf(row),
    invoiceFlag: row.has_invoice == null ? null : row.has_invoice ? 1 : 0,
  };
}
