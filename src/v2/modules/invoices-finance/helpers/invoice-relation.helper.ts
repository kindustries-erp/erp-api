import { TAX_INVOICE_STATUS } from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';

import type { InvoiceRelationDto } from '../dto/invoice-relation.dto';
import { normalizeInvoiceNo } from './invoice-no.helper';

/** Cột cần để ghép hóa đơn với hóa đơn gốc. */
export type InvoiceRelationSource = Omit<InvoiceRelationRow, 'invoiceDate'>;

/** Hóa đơn ứng viên đọc từ DB: có thể là gốc, hoặc là hóa đơn nhắc tới gốc. */
export interface InvoiceRelationRow {
  id: string;
  direction: string;
  invoiceNo: string;
  serialNo: string | null;
  sellerTaxCode: string | null;
  invoiceDate: string;
  totalAmount: string | null;
  taxInvoiceStatus: number | null;
  relatedInvoiceNo: string | null;
  relatedSerialNo: string | null;
}

export interface InvoiceRelations {
  relations: InvoiceRelationDto[];
}

/** Một lần ghép còn hiệu lực giữa hóa đơn điều chỉnh và hóa đơn gốc. */
export interface InvoiceMatchRow {
  matchId: string;
  originalId: string;
  adjustingId: string;
}

/** Ký hiệu bỏ số mẫu đứng đầu: `1C26TAA` và `C26TAA` là một. */
export const serialKey = (serial: string | null | undefined): string =>
  (serial ?? '')
    .trim()
    .toUpperCase()
    .replace(/^\d(?=[CK]\d{2})/, '');

const keyOf = (
  direction: string,
  seller: string | null | undefined,
  no: string | null | undefined,
  serial: string | null | undefined,
): string =>
  [
    direction,
    seller ?? '',
    normalizeInvoiceNo(no) ?? '',
    serialKey(serial),
  ].join('|');

const ownKey = (r: InvoiceRelationSource | InvoiceRelationRow) =>
  keyOf(r.direction, r.sellerTaxCode, r.invoiceNo, r.serialNo);
const relatedKey = (r: InvoiceRelationSource | InvoiceRelationRow) =>
  keyOf(r.direction, r.sellerTaxCode, r.relatedInvoiceNo, r.relatedSerialNo);

/**
 * Hóa đơn sau là thay thế hay điều chỉnh: theo trạng thái của chính nó (2/3); nếu nó đã đổi
 * trạng thái (lại bị điều chỉnh, thay thế) thì suy từ trạng thái của hóa đơn gốc.
 */
function isReplacement(
  followerStatus: number | null | undefined,
  originalStatus: number | null | undefined,
): boolean {
  if (followerStatus === TAX_INVOICE_STATUS.REPLACEMENT) return true;
  if (followerStatus === TAX_INVOICE_STATUS.ADJUSTMENT) return false;
  return originalStatus === TAX_INVOICE_STATUS.REPLACED;
}

const toRelation = (
  role: InvoiceRelationDto['role'],
  row: InvoiceRelationRow,
): InvoiceRelationDto => ({
  role,
  id: row.id,
  invoiceNo: row.invoiceNo,
  serialNo: row.serialNo ?? undefined,
  invoiceDate: row.invoiceDate,
  totalAmount: Number(row.totalAmount ?? 0),
  taxInvoiceStatus: row.taxInvoiceStatus ?? undefined,
});

/**
 * Quan hệ hai chiều của từng hóa đơn từ danh sách ứng viên đã nạp. Lần ghép do kế toán xác nhận (`matches`)
 * được ưu tiên hơn số hóa đơn gốc ghi trên hóa đơn, và có `matchId`.
 */
export function buildInvoiceRelations(
  invoices: InvoiceRelationSource[],
  rows: InvoiceRelationRow[],
  matches: InvoiceMatchRow[] = [],
): Map<string, InvoiceRelations> {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const matchOf = new Map(matches.map((m) => [m.adjustingId, m]));
  const byOwn = new Map<string, InvoiceRelationRow>();
  const byRelated = new Map<string, InvoiceRelationRow[]>();
  for (const row of rows) {
    byOwn.set(ownKey(row), row);
    if (!row.relatedInvoiceNo) continue;
    const key = relatedKey(row);
    byRelated.set(key, [...(byRelated.get(key) ?? []), row]);
  }

  const result = new Map<string, InvoiceRelations>();
  for (const invoice of invoices) {
    const relations = [
      ...originalOf(invoice, byId, byOwn, matchOf.get(invoice.id)),
      ...followersOf(invoice, byId, byRelated, matchOf),
    ];
    if (relations.length) result.set(invoice.id, { relations });
  }
  return result;
}

function originalOf(
  invoice: InvoiceRelationSource,
  byId: ReadonlyMap<string, InvoiceRelationRow>,
  byOwn: ReadonlyMap<string, InvoiceRelationRow>,
  match: InvoiceMatchRow | undefined,
): InvoiceRelationDto[] {
  const matched = match && byId.get(match.originalId);
  if (matched)
    return [{ ...toRelation('ADJUSTS', matched), matchId: match.matchId }];
  if (!invoice.relatedInvoiceNo) return [];
  const original = byOwn.get(relatedKey(invoice));
  const role = isReplacement(
    invoice.taxInvoiceStatus,
    original?.taxInvoiceStatus,
  )
    ? 'REPLACES'
    : 'ADJUSTS';
  return [
    original && original.id !== invoice.id
      ? toRelation(role, original)
      : {
          role,
          invoiceNo: invoice.relatedInvoiceNo,
          serialNo: invoice.relatedSerialNo ?? undefined,
        },
  ];
}

function followersOf(
  invoice: InvoiceRelationSource,
  byId: ReadonlyMap<string, InvoiceRelationRow>,
  byRelated: ReadonlyMap<string, InvoiceRelationRow[]>,
  matchOf: ReadonlyMap<string, InvoiceMatchRow>,
): InvoiceRelationDto[] {
  // Hóa đơn nêu số này nhưng kế toán đã ghép vào hóa đơn khác thì không còn thuộc hóa đơn này.
  const named = (byRelated.get(ownKey(invoice)) ?? []).filter(
    (row) => row.id !== invoice.id && !matchOf.has(row.id),
  );
  const matched = [...matchOf.values()]
    .filter((match) => match.originalId === invoice.id)
    .flatMap((match) => byId.get(match.adjustingId) ?? []);
  return [...matched, ...named]
    .sort(
      (a, b) =>
        a.invoiceDate.localeCompare(b.invoiceDate) ||
        a.invoiceNo.localeCompare(b.invoiceNo, 'vi', { numeric: true }) ||
        a.id.localeCompare(b.id),
    )
    .map((row) => {
      const match = matchOf.get(row.id);
      if (match)
        return { ...toRelation('ADJUSTED_BY', row), matchId: match.matchId };
      return toRelation(
        isReplacement(row.taxInvoiceStatus, invoice.taxInvoiceStatus)
          ? 'REPLACED_BY'
          : 'ADJUSTED_BY',
        row,
      );
    });
}
