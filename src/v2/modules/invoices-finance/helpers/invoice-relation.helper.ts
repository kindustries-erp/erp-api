import {
  isCountedTaxStatus,
  TAX_INVOICE_STATUS,
} from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';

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
  /** Tổng hóa đơn gốc cộng các lần điều chỉnh còn hiệu lực; chỉ có khi đã bị điều chỉnh. */
  adjustedTotalAmount?: number;
}

/** Ký hiệu bỏ số mẫu đứng đầu: `1C26TAA` và `C26TAA` là một. */
const serialKey = (serial: string | null | undefined): string =>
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

/** Ghép quan hệ hai chiều cho từng hóa đơn từ một danh sách ứng viên đã nạp. */
export function buildInvoiceRelations(
  invoices: InvoiceRelationSource[],
  rows: InvoiceRelationRow[],
): Map<string, InvoiceRelations> {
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
    const relations: InvoiceRelationDto[] = [];
    if (invoice.relatedInvoiceNo) {
      const original = byOwn.get(relatedKey(invoice));
      const role = isReplacement(
        invoice.taxInvoiceStatus,
        original?.taxInvoiceStatus,
      )
        ? 'REPLACES'
        : 'ADJUSTS';
      relations.push(
        original && original.id !== invoice.id
          ? toRelation(role, original)
          : {
              role,
              invoiceNo: invoice.relatedInvoiceNo,
              serialNo: invoice.relatedSerialNo ?? undefined,
            },
      );
    }
    const followers = (byRelated.get(ownKey(invoice)) ?? []).filter(
      (row) => row.id !== invoice.id,
    );
    for (const row of followers)
      relations.push(
        toRelation(
          isReplacement(row.taxInvoiceStatus, invoice.taxInvoiceStatus)
            ? 'REPLACED_BY'
            : 'ADJUSTED_BY',
          row,
        ),
      );
    if (!relations.length) continue;

    const adjustments = relations.filter((r) => r.role === 'ADJUSTED_BY');
    result.set(invoice.id, {
      relations,
      adjustedTotalAmount: adjustments.length
        ? adjustments
            .filter((r) => isCountedTaxStatus(r.taxInvoiceStatus))
            .reduce(
              (sum, r) => sum + (r.totalAmount ?? 0),
              Number(invoice.totalAmount ?? 0),
            )
        : undefined,
    });
  }
  return result;
}
