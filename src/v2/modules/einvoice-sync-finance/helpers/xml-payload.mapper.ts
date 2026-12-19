import {
  extractStandardItemCode,
  GdtDirection,
  ParsedVietnamInvoice,
  toLineOriginExtra,
} from '@/v2/core/engines/einvoice-gdt';
import { resolveImportedTaxInvoiceStatus } from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';
import { normalizeInvoiceNo } from '@/v2/modules/invoices-finance/helpers/invoice-no.helper';

import { PortalDetailItem } from './portal-detail-payload.mapper';

/**
 * Khóa định danh hóa đơn từ XML, cùng quy tắc luồng Cổng (`buildInvoiceIdentityWhere`):
 * số chuẩn hóa, ký hiệu, năm lập, chiều và đối tác (MST bán với IN, MST mua với OUT).
 */
export interface XmlInvoiceKey {
  invoiceNoNormalized: string | null;
  serialNo: string | null;
  sellerTaxCode: string | null;
  buyerTaxCode: string | null;
  /** Ngày lập `YYYY-MM-DD`. */
  invoiceDate: string | null;
  direction: GdtDirection;
}

/** Hóa đơn đọc từ XML: khóa, cột khi tạo mới và dòng hàng. */
export interface XmlInvoicePayload {
  key: XmlInvoiceKey;
  header: Record<string, unknown>;
  items: PortalDetailItem[];
  relatedInvoiceNo: string | null;
  relatedSerialNo: string | null;
}

const decimal = (value: number | null | undefined): string | null =>
  value != null ? String(value) : null;

/**
 * Dòng hàng XML: mã hàng chuẩn hóa theo cùng quy tắc bản V1.
 * `knownCodes` (mô tả → mã) dùng khi backfill để giữ mã đã có của hóa đơn cũ.
 */
export function mapXmlItems(
  parsed: ParsedVietnamInvoice,
  direction: GdtDirection,
  knownCodes?: Map<string, string>,
): PortalDetailItem[] {
  return (parsed.items ?? []).map((item, index) => {
    const knownCode = item.description
      ? knownCodes?.get(item.description.trim())
      : undefined;
    const resolved = extractStandardItemCode({
      description: item.description,
      itemCode: item.itemCode || knownCode,
      unit: item.unit,
      preVatAmount: item.preVatAmount,
      discountAmount: item.discountAmount,
      sellerName: parsed.sellerName,
      sellerTaxCode: parsed.sellerTaxCode,
      direction,
    });
    return {
      lineNo: index + 1,
      itemCode: resolved.itemCode || knownCode || item.itemCode || null,
      description: item.description,
      unit: item.unit,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      preVatAmount: item.preVatAmount ?? 0,
      vatRate: item.vatRate,
      vatAmount: item.vatAmount ?? 0,
      discountAmount: item.discountAmount ?? 0,
      totalAmount: item.totalAmount ?? 0,
      extraData: toLineOriginExtra({
        computedFields: item.computedFields ?? [],
        lineKind: item.lineKind,
        vatRateLabel: item.vatRateLabel,
      }),
    };
  });
}

/** Đổi kết quả `parseVietnamInvoiceXml` sang dữ liệu ghi `finance_invoices`. */
export function mapXmlInvoice(
  parsed: ParsedVietnamInvoice,
  direction: GdtDirection,
): XmlInvoicePayload {
  const invoiceNoNormalized = normalizeInvoiceNo(parsed.invoiceNo) || null;
  const relatedInvoiceNo = parsed.relatedInvoiceNo ?? null;
  const relatedSerialNo = parsed.relatedSerialNo ?? null;
  return {
    key: {
      invoiceNoNormalized,
      serialNo: parsed.serialNo ?? null,
      sellerTaxCode: parsed.sellerTaxCode ?? null,
      buyerTaxCode: parsed.buyerTaxCode ?? null,
      invoiceDate: parsed.invoiceDate
        ? String(parsed.invoiceDate).slice(0, 10)
        : null,
      direction,
    },
    header: {
      invoiceNo: parsed.invoiceNo,
      invoiceNoNormalized,
      serialNo: parsed.serialNo,
      invoiceDate: parsed.invoiceDate,
      direction,
      status: 'CONFIRMED',
      taxInvoiceStatus: resolveImportedTaxInvoiceStatus(
        parsed.rawSource,
        parsed.relatedNote,
      ),
      sellerName: parsed.sellerName,
      sellerTaxCode: parsed.sellerTaxCode,
      sellerAddress: parsed.sellerAddress,
      sellerBank: parsed.sellerBank,
      buyerName: parsed.buyerName,
      buyerPersonalName: parsed.buyerPersonalName,
      buyerCccd: parsed.buyerCccd,
      buyerTaxCode: parsed.buyerTaxCode,
      buyerAddress: parsed.buyerAddress,
      description: parsed.description,
      notes: parsed.relatedNote ?? null,
      preVatAmount: String(parsed.preVatAmount ?? 0),
      vatRate: decimal(parsed.vatRate),
      vatAmount: String(parsed.vatAmount ?? 0),
      discountAmount: String(parsed.discountAmount ?? 0),
      totalAmount: String(parsed.totalAmount ?? 0),
      relatedInvoiceNo,
      relatedSerialNo,
      source: 'XML',
    },
    items: mapXmlItems(parsed, direction),
    relatedInvoiceNo,
    relatedSerialNo,
  };
}
