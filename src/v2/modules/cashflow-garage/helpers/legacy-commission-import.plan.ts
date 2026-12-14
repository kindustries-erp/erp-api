/**
 * Bước `import`: nạp file danh sách kiểm kế toán đã điền (hàm thuần). Đối chiếu từng dòng với kết quả
 * phân loại TÍNH LẠI lúc nạp (`classifyLegacyCommissionCase`), không tin số trong file:
 * - `ĐÃ TRẢ TRONG TIỀN ĐÃ CHI` → khoản `WITHIN_PAID`, `ĐÃ TRẢ NGOÀI` → `OUTSIDE`, số tiền = hoa hồng còn lại.
 * - Trống hoặc `CHƯA TRẢ`: không ghi. Loại đã xong (phiếu 6.x mới, đã nạp đợt trước) thì bỏ qua và báo.
 * - Từ chối: khóa không có trong danh sách hiện tại, giá trị Kết quả lạ, ngày sai, dòng trùng, dòng chỉ xem
 *   mà có Kết quả. Còn dòng bị từ chối thì không ghi.
 */
import type {
  CommissionSettlementMethod,
  CommissionSettlementType,
} from '../entities/commission-settlement-garage.entity';
import type { SplitDecision } from './legacy-commission-split.plan';

export const OUTCOME_METHOD: Record<string, CommissionSettlementMethod | null> =
  {
    'CHƯA TRẢ': null,
    'ĐÃ TRẢ TRONG TIỀN ĐÃ CHI': 'WITHIN_PAID',
    'ĐÃ TRẢ NGOÀI': 'OUTSIDE',
  };

export interface ReviewSheetRow {
  /** Số dòng trên sheet. */
  row: number;
  caseId: string;
  type: string;
  code: string;
  outcome: string;
  /** Giá trị ô Ngày trả: `Date`, chuỗi `dd/mm/yyyy` hoặc trống. */
  paidDate: Date | string | null;
  note: string;
}

export type ImportStatus =
  | 'INSERT'
  | 'UNPAID'
  | 'ALREADY_DONE'
  | 'ALREADY_IMPORTED'
  | 'UNKNOWN_KEY'
  | 'BAD_OUTCOME'
  | 'BAD_DATE'
  | 'DUPLICATE'
  | 'INFO_ROW_FILLED';

export interface ImportItem {
  sheet: ReviewSheetRow;
  status: ImportStatus;
  insert: {
    caseId: string;
    type: CommissionSettlementType;
    method: CommissionSettlementMethod;
    amount: number;
    paidDate: string | null;
    note: string | null;
  } | null;
}

export const IMPORT_REJECTS: ReadonlyArray<ImportStatus> = [
  'UNKNOWN_KEY',
  'BAD_OUTCOME',
  'BAD_DATE',
  'DUPLICATE',
  'INFO_ROW_FILLED',
];

const norm = (s: string) => s.trim().toUpperCase().replace(/\s+/g, ' ');

/** `YYYY-MM-DD`; trống → null; sai → undefined. */
export function parsePaidDate(
  v: Date | string | null,
): string | null | undefined {
  if (v === null || v === '') return null;
  if (v instanceof Date) {
    return Number.isNaN(v.getTime()) ? undefined : v.toISOString().slice(0, 10);
  }
  const text = v.trim();
  const vn = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!vn && !iso) return undefined;
  const [d, mo, y] = vn
    ? [Number(vn[1]), Number(vn[2]), Number(vn[3])]
    : [Number(iso![3]), Number(iso![2]), Number(iso![1])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCMonth() === mo - 1 && date.getUTCDate() === d
    ? date.toISOString().slice(0, 10)
    : undefined;
}

export function planImport(
  sheet: ReviewSheetRow[],
  decisions: SplitDecision[],
  imported: ReadonlySet<string>,
): ImportItem[] {
  const byKey = new Map(
    decisions.filter((d) => d.type).map((d) => [`${d.caseId}|${d.type}`, d]),
  );
  const seen = new Set<string>();
  return sheet.map((s): ImportItem => {
    const outcome = norm(s.outcome ?? '');
    const done = (status: ImportStatus): ImportItem => ({
      sheet: s,
      status,
      insert: null,
    });
    if (!s.type) return done(outcome ? 'INFO_ROW_FILLED' : 'UNPAID');
    const key = `${s.caseId}|${s.type}`;
    if (seen.has(key)) return done('DUPLICATE');
    seen.add(key);
    if (outcome && !(outcome in OUTCOME_METHOD)) return done('BAD_OUTCOME');
    const method = outcome ? OUTCOME_METHOD[outcome] : null;
    if (!method) return done('UNPAID');
    const paidDate = parsePaidDate(s.paidDate);
    if (paidDate === undefined) return done('BAD_DATE');
    const decision = byKey.get(key);
    if (!decision) return done('UNKNOWN_KEY');
    if (imported.has(key)) return done('ALREADY_IMPORTED');
    if (decision.status !== 'REVIEW' || decision.remaining <= 0) {
      return done('ALREADY_DONE');
    }
    return {
      sheet: s,
      status: 'INSERT',
      insert: {
        caseId: decision.caseId,
        type: decision.type!,
        method,
        amount: decision.remaining,
        paidDate,
        note: s.note.trim() || null,
      },
    };
  });
}
