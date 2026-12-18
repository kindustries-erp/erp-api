import type {
  GdtDirection,
  GdtRawListItem,
  InvoiceIdentityInput,
} from '@/v2/core/engines/einvoice-gdt';
import {
  parsePortalIsoDate,
  resolvePortalVatRate,
} from '@/v2/core/engines/einvoice-gdt';

const toNumberOrNull = (value: unknown): number | null =>
  value !== undefined && value !== null ? Number(value) : null;

/** Trạng thái thuế (`tthai`), trạng thái xử lý (`ttxly`) và loại hóa đơn của một dòng danh sách. */
export interface PortalListStatus {
  taxInvoiceStatus: number | null;
  taxProcessStatus: number | null;
  taxInvoiceType: string;
}

export function readPortalListStatus(raw: GdtRawListItem): PortalListStatus {
  return {
    taxInvoiceStatus: toNumberOrNull(raw.tthai),
    taxProcessStatus: toNumberOrNull(raw.ttxly),
    taxInvoiceType: raw.__taxInvoiceType || 'STANDARD',
  };
}

/** Khóa định danh: số, ký hiệu, năm lập, MST đối tác (bên bán với IN, bên mua với OUT). */
export function toPortalIdentity(
  raw: GdtRawListItem,
  direction: GdtDirection,
): InvoiceIdentityInput {
  return {
    direction,
    invoiceNo: String(raw.shdon ?? ''),
    serialNo: raw.khhdon ?? null,
    counterpartyTaxCode:
      direction === 'IN' ? (raw.nbmst ?? null) : (raw.nmmst ?? raw.mst ?? null),
    invoiceDate: parsePortalIsoDate(raw.tdlap),
  };
}

/** Cột của hóa đơn mới tạo từ dòng danh sách Cổng (cùng quy tắc bản V1). */
export function mapPortalListItem(
  raw: GdtRawListItem,
  direction: GdtDirection,
): Record<string, unknown> {
  const status = readPortalListStatus(raw);
  const serialNo = raw.khhdon ?? null;
  const invoiceNo = String(raw.shdon ?? '');
  return {
    invoiceNo,
    serialNo,
    invoiceDate: parsePortalIsoDate(raw.tdlap),
    direction,
    status: 'CONFIRMED',
    ...status,
    sellerTaxCode: raw.nbmst ?? null,
    sellerName: raw.nbten ?? null,
    sellerAddress: raw.nbdchi ?? null,
    buyerTaxCode: raw.nmmst ?? raw.mst ?? null,
    buyerName: raw.nmten ?? null,
    buyerAddress: raw.nmdchi ?? null,
    buyerPersonalName: raw.nmtnmua ?? null,
    buyerCccd: raw.nmcmnd ?? null,
    invoiceType: raw.thdon ?? null,
    preVatAmount: String(raw.tgtcthue ?? 0),
    vatRate: resolvePortalVatRate(raw),
    vatAmount: String(raw.tgtthue ?? 0),
    discountAmount: String(raw.ttcktmai ?? 0),
    totalAmount: String(raw.tgtttbso ?? 0),
    source: 'PORTAL',
    externalId: `${serialNo}_${invoiceNo}`,
  };
}

/** Hóa đơn thay thế (2) hoặc điều chỉnh (3). */
export const isReplacementOrAdjustment = (status: number | null | undefined) =>
  status === 2 || status === 3;
