/**
 * Bước `wipe` của migrate garage V1 → V2 (KINDU-4961): xóa cứng dữ liệu tiền của V2 garage trước khi nạp lại
 * từ V1. Giữ `cases_garage` (sync KGara), phiếu NATIVE, khách, tiếp nhận, mua hàng, kho; giữ nhật ký audit.
 * Thứ tự theo khóa ngoại: phân bổ trước sổ nợ (`RESTRICT`), dòng chia trước phiếu.
 */
export interface WipeStep {
  table: string;
  /** Mô tả cho báo cáo. */
  label: string;
  /** Điều kiện lọc; bỏ trống là cả bảng. */
  where?: string;
}

export const WIPE_STEPS: readonly WipeStep[] = [
  {
    table: 'file_attachments',
    label: 'File đính kèm phiếu thu chi garage (trừ phiếu có id V1)',
    // Phiếu V1 được nạp lại cùng id nên file của chúng giữ nguyên, không phải tải lại.
    where:
      "owner_type = 'GARAGE_CASHFLOW_VOUCHER' AND owner_id NOT IN (SELECT id FROM kgara_cashflow_vouchers)",
  },
  { table: 'debt_allocations_garage', label: 'Phân bổ công nợ' },
  { table: 'debts_garage', label: 'Sổ nợ' },
  { table: 'commission_settlements_garage', label: 'Hoa hồng ghi nhận' },
  { table: 'case_invoice_links_garage', label: 'Liên kết hóa đơn' },
  { table: 'operating_expenses_garage', label: 'Chi phí vận hành' },
  { table: 'cashflow_voucher_case_splits_garage', label: 'Dòng chia phiếu' },
  { table: 'cashflow_vouchers_garage', label: 'Phiếu thu chi' },
  { table: 'cashflow_partners_garage', label: 'Danh bạ đối tác thu chi' },
];

const whereOf = (step: WipeStep) => (step.where ? ` WHERE ${step.where}` : '');

export const wipeCountSql = (step: WipeStep): string =>
  `SELECT COUNT(*)::int AS n FROM "${step.table}"${whereOf(step)}`;

export const wipeDeleteSql = (step: WipeStep): string =>
  `DELETE FROM "${step.table}"${whereOf(step)}`;

/** Vụ việc cần dựng lại nợ gốc và đã thu sau khi xóa (mọi vụ chưa xóa, cả KGara lẫn NATIVE). */
export const WIPE_REBUILD_CASES_SQL = `SELECT id::text AS id FROM cases_garage WHERE is_deleted = false ORDER BY id`;

/**
 * Ghi DB chỉ khi có `--apply` và `--confirm=<tên DB>` khớp DB đang kết nối, ở MỌI DB (chặt hơn
 * `getWriteGuard`, vốn chỉ đòi `--confirm` với production) vì bước này xóa cứng.
 */
export function wipeAllowed(argv: readonly string[], dbName: string): boolean {
  if (argv.includes('--dry-run') || !argv.includes('--apply')) return false;
  const confirm = argv.find((a) => a.startsWith('--confirm='));
  return confirm?.slice('--confirm='.length) === dbName;
}
