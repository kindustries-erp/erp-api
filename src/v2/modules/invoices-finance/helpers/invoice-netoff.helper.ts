import { ObjectLiteral, SelectQueryBuilder } from 'typeorm';

import {
  INVOICE_DEBT_AGG_SQL,
  invoiceAmountSql,
} from '@/v2/core/data/invoices/helpers/invoice-effective-amount.sql';

/** Alias của bảng gộp công nợ, dùng trong biểu thức cột và JOIN. */
export const NET_OFF_ALIAS = 'netoff_agg';

/** Số tiền công nợ của hóa đơn `e`: điều chỉnh, sau điều chỉnh, đã thu/chi, còn lại, thu vượt. */
export const INVOICE_AMOUNT = invoiceAmountSql({
  total: 'e.totalAmount',
  status: 'e.taxInvoiceStatus',
  debt: NET_OFF_ALIAS,
});

/** Các số công nợ trả kèm mỗi hóa đơn ở list và detail; `key` là tên trường response. */
export const INVOICE_AMOUNT_FIELDS = [
  { key: 'adjustmentAmount', sql: INVOICE_AMOUNT.adjustment },
  {
    key: 'adjustmentCount',
    sql: `COALESCE(${NET_OFF_ALIAS}.adjustment_count, 0)`,
  },
  { key: 'effectiveAmount', sql: INVOICE_AMOUNT.effective },
  { key: 'netOffAmount', sql: INVOICE_AMOUNT.paid },
  { key: 'remainingAmount', sql: INVOICE_AMOUNT.remaining },
  { key: 'overpaidAmount', sql: INVOICE_AMOUNT.overpaid },
] as const;

export type InvoiceAmounts = Record<
  (typeof INVOICE_AMOUNT_FIELDS)[number]['key'],
  number
>;

export const readInvoiceAmounts = (
  raw: Record<string, unknown> | undefined,
): InvoiceAmounts =>
  Object.fromEntries(
    INVOICE_AMOUNT_FIELDS.map(({ key }) => [key, Number(raw?.[key] ?? 0)]),
  ) as InvoiceAmounts;

/** Gắn bảng gộp công nợ vào query (1 dòng/hóa đơn nên không nhân dòng). */
export const applyNetOffJoin = <T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
): SelectQueryBuilder<T> =>
  qb.leftJoin(
    INVOICE_DEBT_AGG_SQL,
    NET_OFF_ALIAS,
    `${NET_OFF_ALIAS}.invoice_id = e.id`,
  );
