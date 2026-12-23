import type { EinvoiceDraftFinance } from '../entities/einvoice-draft-finance.entity';

export interface IssuedInvoiceRef {
  sellerTaxCode: string;
  serialNo: string;
  /** Số hóa đơn đã bỏ số 0 đầu, như `finance_invoices.invoice_no_normalized`. */
  invoiceNo: string;
}

/** SInvoice trả số hóa đơn gồm ký hiệu + số (`C26TWK2315`); Cổng Thuế tách riêng hai phần. */
export function issuedInvoiceRef(
  d: Pick<
    EinvoiceDraftFinance,
    'invoiceNo' | 'invoiceSeries' | 'supplierTaxCode'
  >,
): IssuedInvoiceRef | null {
  if (!d.invoiceNo?.startsWith(d.invoiceSeries)) return null;
  const invoiceNo = d.invoiceNo
    .slice(d.invoiceSeries.length)
    .replace(/^0+(?=\d)/, '');
  return /^\d+$/.test(invoiceNo)
    ? {
        sellerTaxCode: d.supplierTaxCode,
        serialNo: d.invoiceSeries,
        invoiceNo,
      }
    : null;
}

export const financeInvoiceKey = (r: IssuedInvoiceRef): string =>
  `${r.sellerTaxCode}|${r.serialNo.trim().toUpperCase()}|${r.invoiceNo}`;
