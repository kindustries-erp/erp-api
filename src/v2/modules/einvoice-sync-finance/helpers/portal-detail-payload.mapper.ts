import { classifyInvoiceLine } from '@/v2/core/engines/einvoice-gdt';
import { extractStandardItemCode } from '@/v2/modules/invoices-finance/helpers/invoice-item-code.helper';
import { normalizeUom } from '@/v2/modules/invoices-finance/helpers/uom.helper';

/** Dòng hàng chuẩn hóa từ JSON chi tiết của Cổng. */
export interface PortalDetailItem {
  /** Thứ tự dòng trên hóa đơn gốc, từ 1. */
  lineNo?: number | null;
  description?: string | null;
  itemCode?: string | null;
  unit?: string | null;
  quantity?: number | null;
  unitPrice?: number | null;
  preVatAmount?: number | null;
  vatRate?: number | null;
  vatAmount?: number | null;
  discountAmount?: number | null;
  totalAmount?: number | null;
  [key: string]: unknown;
}

/** Header (chỉ field Cổng quản) và dòng hàng, đưa vào bước áp chi tiết. */
export interface PortalDetailPayload {
  header: Record<string, unknown>;
  items: PortalDetailItem[];
}

export interface PortalDetailContext {
  direction: string;
  sellerTaxCode: string | null;
  buyerTaxCode: string | null;
  taxInvoiceStatus: number | null;
}

const num = (value: unknown): number | undefined =>
  value != null ? Number(value) : undefined;

/** Thuế suất `tsuat` có thể là "8", "8%", 0.08: trả số như Cổng gửi, đổi sang thập phân khi tính. */
function parseRate(value: unknown): number | undefined {
  if (value == null) return undefined;
  const n = typeof value === 'string' ? parseFloat(value) : Number(value);
  return isNaN(n) ? undefined : n;
}

function mapLine(
  line: any,
  json: any,
  ctx: PortalDetailContext,
): PortalDetailItem {
  const preVat = line.thtien != null ? Number(line.thtien) : 0;
  const vatRate = parseRate(line.tsuat);
  const decimalRate =
    vatRate != null ? (Math.abs(vatRate) > 1 ? vatRate / 100 : vatRate) : 0;
  let vatAmount = line.tthue != null ? Number(line.tthue) : 0;
  if (!vatAmount && decimalRate && preVat) {
    vatAmount = Math.round(preVat * decimalRate);
  }
  const discount = line.stckhau != null ? Number(line.stckhau) : 0;
  const rawCode = line.mhhdvu || line.mhang || line.ma || undefined;
  const resolved = extractStandardItemCode({
    description: line.ten,
    itemCode: rawCode,
    unit: line.dvtinh,
    preVatAmount: preVat,
    discountAmount: discount,
    sellerName: json.nbten,
    sellerTaxCode: ctx.sellerTaxCode,
    direction: ctx.direction as 'IN' | 'OUT',
  });
  return {
    itemCode: resolved.itemCode || rawCode || undefined,
    description: line.ten,
    unit: normalizeUom(line.dvtinh) ?? undefined,
    quantity: num(line.sluong),
    unitPrice: num(line.dgia),
    preVatAmount: preVat,
    vatRate,
    vatAmount,
    discountAmount: discount,
    totalAmount: preVat + vatAmount - discount,
  };
}

/** Đổi JSON `invoices/detail` sang header + dòng hàng (cùng quy tắc bản V1). */
export function mapPortalDetail(
  json: any,
  ctx: PortalDetailContext,
): PortalDetailPayload {
  const lines = ((json?.hdhhdvu as any[]) || []).map((line) =>
    mapLine(line, json, ctx),
  );
  const items = lines.map((item, index) => ({
    ...item,
    lineNo: index + 1,
    ...classifyInvoiceLine(item, {
      buyerTaxCode: ctx.buyerTaxCode,
      direction: ctx.direction,
      invoiceLineCount: lines.length,
      taxInvoiceStatus: ctx.taxInvoiceStatus,
      headerDiscountAmount: json.ttcktmai != null ? Number(json.ttcktmai) : 0,
    }),
  }));

  return {
    header: {
      preVatAmount: num(json.tgtcthue),
      vatAmount: num(json.tgtthue),
      discountAmount: num(json.ttcktmai),
      totalAmount: num(json.tgtttbso),
      sellerName: json.nbten,
      sellerAddress: json.nbdchi,
      buyerName: json.nmten,
      buyerAddress: json.nmdchi,
      buyerPersonalName: json.nmtnmua,
      buyerCccd: json.nmcmnd,
      buyerTaxCode: json.mst,
      description: lines.length > 0 ? lines[0].description : undefined,
      taxInvoiceStatus: num(json.tthai),
      taxProcessStatus: num(json.ttxly),
    },
    items,
  };
}
