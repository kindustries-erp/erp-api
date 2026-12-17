import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CASE_EXPECTED_VOUCHERS_SQL } from '../helpers/case-voucher-lines.sql';
import { CASE_PAYABLE_COMMISSIONS } from '../rules/case-commission.rules';

export interface LegacyCaseExportExtra {
  /** Payload KGara chỉ gồm khóa hoa hồng; `rules/` đọc để tách chi phí. */
  commissionSource: Record<string, unknown> | null;
  /** Bút toán lãi gộp; null khi không có. */
  journalItems: unknown;
  /** Ghi chú trên phiếu KGara. */
  sourceNote: string | null;
  /** Thời điểm dữ liệu KGara được tải. */
  dataAsOf: Date | null;
  /** Số hóa đơn liên kết, cách nhau bằng dấu phẩy. */
  invoiceNos: string | null;
  /** Dự thu: phiếu thu dự kiến chưa thu. */
  expectedIn: number;
  /** Dự chi: phiếu chi chờ duyệt và đã duyệt. */
  plannedOut: number;
}

const CHUNK = 2000;

const COMMISSION_KEYS_SQL = CASE_PAYABLE_COMMISSIONS.map(
  (c) => `'${c.rawKey}', k.raw_data -> '${c.rawKey}'`,
).join(', ');

/** Cùng cách chọn dòng lãi gộp với projector và drawer. */
const CASE_SQL = `
SELECT k.id, k.raw_data->>'GhiChu' AS "sourceNote", k.data_as_of AS "dataAsOf",
  g.items AS "journalItems",
  jsonb_build_object(${COMMISSION_KEYS_SQL}) AS "commissionSource"
FROM kgara_cases k
LEFT JOIN LATERAL (
  SELECT p.raw_data->'journal_items' AS items
  FROM kgara_gross_profit p
  WHERE p.hd_phieu_dich_vu_id = k.hd_phieu_dich_vu_id
    OR (p.vu_viec_code = k.so_chung_tu AND p.branch_external_id = k.branch_external_id)
  ORDER BY p.updated_at DESC LIMIT 1
) g ON true
WHERE k.id = ANY($1::uuid[])`;

const INVOICE_SQL = `
SELECT l.case_id AS id,
  string_agg(DISTINCT COALESCE(i.invoice_no, l.invoice_id::text), ', ') AS "invoiceNos"
FROM case_invoice_links_garage l
LEFT JOIN finance_invoices i ON i.id = l.invoice_id
WHERE l.case_id = ANY($1::uuid[]) AND COALESCE(i.is_deleted, false) = false
GROUP BY l.case_id`;

interface CaseRow {
  id: string;
  sourceNote: string | null;
  dataAsOf: Date | null;
  journalItems: unknown;
  commissionSource: Record<string, unknown> | null;
}

/** Số liệu chỉ file xuất cần, đọc theo lô. Người gọi phải lọc quyền xem trước khi đưa id vào. */
@Injectable()
export class LegacyCaseExportReader {
  constructor(private readonly dataSource: DataSource) {}

  async read(ids: string[]): Promise<Map<string, LegacyCaseExportExtra>> {
    const result = new Map<string, LegacyCaseExportExtra>();
    if (!ids.length) return result;
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK);
      const cases: CaseRow[] = await this.dataSource.query(CASE_SQL, [chunk]);
      const invoices: { id: string; invoiceNos: string }[] =
        await this.dataSource.query(INVOICE_SQL, [chunk]);
      const vouchers: {
        id: string;
        expectedIn: string;
        plannedOut: string;
      }[] = await this.dataSource.query(CASE_EXPECTED_VOUCHERS_SQL, [chunk]);
      const voucherById = new Map(vouchers.map((r) => [r.id, r]));
      const caseById = new Map(cases.map((r) => [r.id, r]));
      const invoiceById = new Map(invoices.map((r) => [r.id, r.invoiceNos]));
      for (const id of chunk) {
        const row = caseById.get(id);
        result.set(id, {
          commissionSource: row?.commissionSource ?? null,
          journalItems: row?.journalItems ?? null,
          sourceNote: row?.sourceNote ?? null,
          dataAsOf: row?.dataAsOf ?? null,
          invoiceNos: invoiceById.get(id) ?? null,
          expectedIn: Number(voucherById.get(id)?.expectedIn ?? 0),
          plannedOut: Number(voucherById.get(id)?.plannedOut ?? 0),
        });
      }
    }
    return result;
  }
}
