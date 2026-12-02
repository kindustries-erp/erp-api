/**
 * Đánh giá kết quả bước `preflight` (hàm thuần): điều gì chặn các bước ghi, điều gì chỉ cần lưu ý.
 */
export const REQUIRED_MIGRATIONS = [
  'AddCasesGarageKgaraCommission20261130100000',
  'CreateCommissionSettlementsGarage20261130150000',
] as const;

export interface PreflightFacts {
  appliedMigrations: string[];
  /** Lượt đồng bộ KGara chưa kết thúc, bắt đầu trong 2 giờ gần nhất. */
  runningSyncs: number;
  /** Phiếu có cảnh báo TK 1543 khác số hoa hồng trên phiếu. */
  ledgerMismatchCases: number;
  /** Phiếu hoàn thành có HH chung khác số đang lưu trên `cases_garage` (bước `cases` chưa chạy). */
  generalNotBackfilled: number;
  /** Phiếu chi 6.x chưa ở trạng thái đã chi. */
  pendingCommissionVouchers: number;
}

export interface PreflightResult {
  blockers: string[];
  notes: string[];
}

export function evaluatePreflight(f: PreflightFacts): PreflightResult {
  const missing = REQUIRED_MIGRATIONS.filter(
    (m) => !f.appliedMigrations.includes(m),
  );
  const blockers = [
    ...missing.map((m) => `Chưa chạy migration ${m} (bước migrate).`),
    ...(f.runningSyncs > 0
      ? [
          `Có ${f.runningSyncs} lượt đồng bộ KGara chưa kết thúc; chờ xong rồi chạy các bước ghi.`,
        ]
      : []),
  ];
  const notes = [
    ...(f.ledgerMismatchCases > 0
      ? [
          `${f.ledgerMismatchCases} phiếu có TK 1543 lệch số hoa hồng: sổ nợ giữ một dòng NCC (D7).`,
        ]
      : []),
    ...(f.generalNotBackfilled > 0
      ? [
          `${f.generalNotBackfilled} phiếu chưa lưu HH chung: chạy bước cases trước split.`,
        ]
      : []),
    ...(f.pendingCommissionVouchers > 0
      ? [
          `${f.pendingCommissionVouchers} phiếu chi hoa hồng chưa ở trạng thái đã chi: không được tính là đã trả.`,
        ]
      : []),
  ];
  return { blockers, notes };
}
