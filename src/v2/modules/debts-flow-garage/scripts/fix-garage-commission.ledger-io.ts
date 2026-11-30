/**
 * Ghi lại nguyên trạng sổ nợ một vụ từ ảnh chụp (`LEDGER_RAW_SQL`): dùng cho khôi phục sổ nợ và cho
 * bước tự kiểm trong dry-run của `ledger`. Chạy trong transaction của bước gọi.
 */
import { LEDGER_RAW_SQL } from '../helpers/garage-ledger-resync.sql';
import {
  hashLedgerSnapshot,
  type LedgerBackupCase,
  type LedgerSnapshotRow,
} from '../helpers/legacy-commission-ledger.plan';
import type { CommissionFixContext } from './fix-garage-commission.session';

const INSERT_DEBT_SQL = `INSERT INTO debts_garage SELECT * FROM jsonb_populate_record(NULL::debts_garage, $1::jsonb)`;
const INSERT_ALLOCATION_SQL = `INSERT INTO debt_allocations_garage SELECT * FROM jsonb_populate_record(NULL::debt_allocations_garage, $1::jsonb)`;

export const currentLedgerHash = async (
  ctx: Pick<CommissionFixContext, 'query'>,
  caseId: string,
): Promise<string> =>
  hashLedgerSnapshot(
    await ctx.query<LedgerSnapshotRow>(LEDGER_RAW_SQL, [caseId]),
  );

/** Xóa mọi dòng nợ và phân bổ của vụ rồi chèn lại ảnh chụp; ném lỗi nếu kết quả không đúng ảnh chụp. */
export async function restoreLedgerCase(
  ctx: Pick<CommissionFixContext, 'query'>,
  c: Pick<LedgerBackupCase, 'caseId' | 'code' | 'before'>,
): Promise<void> {
  await ctx.query(
    `DELETE FROM debt_allocations_garage WHERE debt_id IN (SELECT id FROM debts_garage WHERE case_id = $1)`,
    [c.caseId],
  );
  await ctx.query(`DELETE FROM debts_garage WHERE case_id = $1`, [c.caseId]);
  for (const row of c.before) {
    await ctx.query(INSERT_DEBT_SQL, [JSON.stringify(row.debt)]);
  }
  for (const row of c.before) {
    for (const a of row.allocations) {
      await ctx.query(INSERT_ALLOCATION_SQL, [JSON.stringify(a)]);
    }
  }
  if (
    (await currentLedgerHash(ctx, c.caseId)) !== hashLedgerSnapshot(c.before)
  ) {
    throw new Error(
      `Vụ ${c.code}: sau khôi phục không khớp ảnh chụp cũ; đã hủy.`,
    );
  }
}
