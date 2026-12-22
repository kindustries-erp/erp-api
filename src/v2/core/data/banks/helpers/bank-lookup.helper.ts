import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

/** Ngân hàng rút gọn để hiển thị kèm bản ghi khác (tài khoản nhận lương, người nhận...) */
export interface BankSummaryRow {
  id: string;
  code: string;
  shortName: string;
  name: string;
  bin: string;
  logoUrl: string | null;
}

/** Nạp ngân hàng (chưa xóa) theo danh sách id, một query cho cả trang dữ liệu. */
export async function findBankSummaries(
  m: Pick<EntityManager, 'query'>,
  bankIds: Array<string | null | undefined>,
): Promise<Map<string, BankSummaryRow>> {
  const ids = [...new Set(bankIds.filter((id): id is string => Boolean(id)))];
  if (!ids.length) return new Map();
  const rows: BankSummaryRow[] = await m.query(
    `SELECT id, code, short_name AS "shortName", name, bin, logo_url AS "logoUrl"
       FROM banks_management WHERE id = ANY($1::uuid[]) AND is_deleted = false`,
    [ids],
  );
  return new Map(rows.map((r) => [r.id, r]));
}

/** Trước khi ghi `bank_id`: ngân hàng phải tồn tại, chưa xóa và đang hoạt động, nếu không trả 400. */
export async function assertBankActive(
  m: Pick<EntityManager, 'query'>,
  bankId?: string | null,
): Promise<void> {
  if (!bankId) return;
  const rows: unknown[] = await m.query(
    'SELECT 1 FROM banks_management WHERE id = $1 AND is_deleted = false AND is_active = true LIMIT 1',
    [bankId],
  );
  if (!rows.length) {
    throw new BadRequestException(
      'Ngân hàng không tồn tại hoặc đã ngừng hoạt động',
    );
  }
}
