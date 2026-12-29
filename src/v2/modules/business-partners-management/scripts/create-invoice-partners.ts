import {
  CANDIDATE_ROWS_SQL,
  groupCandidates,
  nextPartnerCode,
  normalizePartnerCode,
  partnerCodePrefix,
} from '@/v2/core/data/business-partners';
import { normalizeTaxCode } from '@/common/utils/invoice-partner-key.util';

/** Phần của `pg.Client` mà bước này cần; test truyền bản giả. */
export interface QueryClient {
  query(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: any[]; rowCount: number | null }>;
}

/**
 * MST trên hóa đơn chưa có đối tác: mỗi MST tạo một đối tác, cùng quy tắc gom tên, loại và đánh mã với nút
 * "Đồng bộ từ hóa đơn" (`BusinessPartnerInvoiceSyncService`). Chạy trong transaction của script.
 * Trả về số đối tác đã tạo.
 */
export async function createInvoicePartners(
  client: QueryClient,
): Promise<number> {
  const rows = (await client.query(CANDIDATE_ROWS_SQL, [null])).rows;
  const existing = (
    await client.query(
      `SELECT tax_code FROM business_partners_management
        WHERE is_deleted = false AND tax_code IS NOT NULL`,
    )
  ).rows as { tax_code: string }[];
  const taken = new Set(existing.map((row) => normalizeTaxCode(row.tax_code)));
  const missing = groupCandidates(rows).filter((c) => !taken.has(c.taxCode));

  const codesByType = new Map<string, string[]>();
  for (const candidate of missing) {
    const type = candidate.partnerType;
    let codes = codesByType.get(type);
    if (!codes) {
      const found = await client.query(
        `SELECT code FROM business_partners_management
          WHERE code LIKE $1 OR partner_type = $2`,
        [`${partnerCodePrefix(type)}%`, type],
      );
      codes = found.rows.map((row: { code: string }) => row.code);
      codesByType.set(type, codes);
    }
    const code = normalizePartnerCode(nextPartnerCode(codes, type));
    codes.push(code);
    await client.query(
      `INSERT INTO business_partners_management
         (code, name, partner_type, tax_code, address, status, extra_data)
       VALUES ($1, $2, $3, $4, $5, 'ACTIVE', '{"importSource":"invoices"}'::jsonb)`,
      [code, candidate.name, type, candidate.taxCode, candidate.address],
    );
  }
  return missing.length;
}
