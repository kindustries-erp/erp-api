import { TAX_INVOICE_STATUS } from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';
import { findRelatedInvoiceInTexts } from '@/v2/core/engines/einvoice-gdt/helpers/related-invoice-text.helper';

import type { MatchInvoiceDto } from '../dto/invoice-adjustment-match.dto';
import type {
  MatchInvoice,
  OriginalInvoice,
  PendingAdjustment,
} from './invoice-adjustment-match.engine';
import type {
  MatchInvoiceRow,
  MatchInvoiceTextRow,
} from './invoice-adjustment-match.sql';
import { normalizeInvoiceNo } from './invoice-no.helper';
import { serialKey } from './invoice-relation.helper';

/** Hóa đơn gốc mà hóa đơn điều chỉnh nêu: cột riêng trước, không có thì đọc trong nội dung. */
export function readReference(
  row: MatchInvoiceTextRow,
): { invoiceNo: string; serialNo: string | null } | null {
  if (row.related_invoice_no)
    return {
      invoiceNo: row.related_invoice_no,
      serialNo: row.related_serial_no,
    };
  return findRelatedInvoiceInTexts([row.description, ...row.lines]);
}

const toEngineInvoice = (row: MatchInvoiceTextRow): MatchInvoice => ({
  id: row.id,
  direction: row.direction,
  sellerTaxCode: row.seller_tax_code,
  partnerTaxCode: row.partner_tax_code,
  invoiceDate: row.invoice_date,
  totalAmount: row.total_amount,
  lines: row.lines,
});

export function toPendingAdjustment(
  row: MatchInvoiceTextRow,
): PendingAdjustment {
  const reference = readReference(row);
  return {
    ...toEngineInvoice(row),
    reference: reference && {
      invoiceNo: normalizeInvoiceNo(reference.invoiceNo) ?? '',
      serial: serialKey(reference.serialNo),
    },
  };
}

export const toOriginalInvoice = (
  row: MatchInvoiceTextRow,
): OriginalInvoice => ({
  ...toEngineInvoice(row),
  invoiceNo: normalizeInvoiceNo(row.invoice_no) ?? '',
  serial: serialKey(row.serial_no),
  adjusted: row.tax_invoice_status === TAX_INVOICE_STATUS.ADJUSTED,
  effectiveAmount: row.effective_amount,
  hasMatches: row.adjustment_count > 0,
});

export const toMatchInvoice = (row: MatchInvoiceRow): MatchInvoiceDto => ({
  id: row.id,
  direction: row.direction,
  invoiceNo: row.invoice_no,
  serialNo: row.serial_no ?? undefined,
  invoiceDate: row.invoice_date,
  partnerName: row.partner_name ?? undefined,
  partnerTaxCode: row.partner_tax_code ?? undefined,
  totalAmount: row.total_amount,
  adjustmentAmount: row.adjustment_amount,
  effectiveAmount: row.effective_amount,
  netOffAmount: row.paid_amount,
});

export const matchInvoiceCode = (
  row: Pick<MatchInvoiceRow, 'serial_no' | 'invoice_no'>,
): string => [row.serial_no, row.invoice_no].filter(Boolean).join('-');
