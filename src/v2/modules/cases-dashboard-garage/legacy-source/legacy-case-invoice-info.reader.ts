import type { EntityManager } from 'typeorm';

/** Hóa đơn đầu ra gắn với phiếu (bảng V1 `kgara_case_linked_invoice`). */
export interface LegacyCaseInvoice {
  invoiceId: string;
  invoiceNo: string;
  buyerName: string;
  buyerTaxCode: string;
  totalAmount: number;
}

/** Thông tin V1 của một phiếu mà V2 chưa lưu: VAT tách khách/bảo hiểm và hóa đơn đầu ra. */
export interface LegacyCaseInvoiceInfo {
  /** `TienThue` của KGara. */
  vatTotal: number;
  /** `TienThueKH`, `TienThueBH`; 0 khi KGara không tách. */
  vatCustomer: number;
  vatInsurer: number;
  /** Cờ `XeLamBaoHiem` của KGara. */
  insuranceCar: boolean;
  invoices: LegacyCaseInvoice[];
}

const num = (v: unknown) => Number(v) || 0;
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/**
 * Đọc VAT tách khách/bảo hiểm (`kgara_cases.raw_data`) và hóa đơn đầu ra đã gắn của các phiếu.
 * Cổng tạm, chỉ đọc; gỡ khi V2 lưu được hai thông tin này.
 */
export async function loadLegacyCaseInvoiceInfo(
  m: EntityManager,
  caseIds: readonly string[],
): Promise<Map<string, LegacyCaseInvoiceInfo>> {
  const out = new Map<string, LegacyCaseInvoiceInfo>();
  if (caseIds.length === 0) return out;
  const ids = [...new Set(caseIds)];

  const cases: Record<string, unknown>[] = await m.query(
    `SELECT c.id::text AS case_id,
            c.raw_data ->> 'TienThue' AS vat_total,
            c.raw_data ->> 'TienThueKH' AS vat_kh,
            c.raw_data ->> 'TienThueBH' AS vat_bh,
            c.raw_data -> 'XeLamBaoHiem' AS insurance_car
       FROM kgara_cases c
      WHERE c.id = ANY($1::uuid[])`,
    [ids],
  );
  for (const r of cases) {
    out.set(String(r.case_id), {
      vatTotal: num(r.vat_total),
      vatCustomer: num(r.vat_kh),
      vatInsurer: num(r.vat_bh),
      insuranceCar: Boolean(r.insurance_car),
      invoices: [],
    });
  }

  const invoices: Record<string, unknown>[] = await m.query(
    `SELECT l."caseDbId"::text AS case_id, i.id::text AS invoice_id, i.invoice_no,
            i.buyer_name, i.buyer_tax_code, i.total_amount
       FROM kgara_case_linked_invoice l
       JOIN erp_invoices i ON i.id = l."invoiceId"
      WHERE l."caseDbId" = ANY($1::uuid[]) AND l."linkType" = 'OUT'
      ORDER BY l."createdAt" ASC, l.id ASC`,
    [ids],
  );
  for (const r of invoices) {
    const info = out.get(String(r.case_id));
    if (!info) continue;
    info.invoices.push({
      invoiceId: String(r.invoice_id),
      invoiceNo: text(r.invoice_no),
      buyerName: text(r.buyer_name),
      buyerTaxCode: text(r.buyer_tax_code),
      totalAmount: num(r.total_amount),
    });
  }
  return out;
}
