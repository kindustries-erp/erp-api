import type { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import type { ParsedStatementRow } from '../import/statement.types';

/** Ngày giao dịch theo giờ VN (YYYY-MM-DD), cùng quy ước cột `trans_date` của dòng tiền. */
export function vnDateOf(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(at);
}

type KeySource = {
  referenceNumber?: string | null;
  transactedAt: Date | string;
  debitAmount: number | string;
  creditAmount: number | string;
  description?: string | null;
};

/** Khóa khử trùng, cùng quy tắc import V1: số tham chiếu, nếu không có thì thời điểm + số tiền + diễn giải. */
export function statementKey(r: KeySource): string {
  if (r.referenceNumber) return `REF_${r.referenceNumber}`;
  return [
    new Date(r.transactedAt).toISOString(),
    Number(r.debitAmount || 0),
    Number(r.creditAmount || 0),
    (r.description || '').trim(),
  ].join('_');
}

/** Độ dài cột `dedupe_key`. */
const MAX_KEY_LENGTH = 512;

/** Khóa khử trùng lưu ở DB: khóa nội dung, dòng giống hệt lần thứ n (n ≥ 1) trong cùng tài khoản thêm hậu tố `#n`. */
export function dedupeKeyOf(base: string, occurrence: number): string {
  // Cắt phần nội dung, không cắt hậu tố: mất hậu tố thì mọi lần lặp ra cùng một khóa.
  const suffix = occurrence > 0 ? `#${occurrence}` : '';
  return base.slice(0, MAX_KEY_LENGTH - suffix.length) + suffix;
}

const DAY_MS = 24 * 3600 * 1000;
/** Hai bản ghi của cùng một giao dịch có thể lệch ngày (ngày khách thực hiện và ngày ngân hàng ghi sổ). */
const WINDOW_DAYS = 2;

/** Đủ gần để là cùng một giao dịch. Sổ quỹ dùng lại số phiếu theo năm nên chung số tham chiếu là chưa đủ. */
export function isNearInTime(a: Date | string, b: Date | string): boolean {
  return (
    Math.abs(new Date(a).getTime() - new Date(b).getTime()) <=
    WINDOW_DAYS * DAY_MS
  );
}

/** Giờ cắt khi tính số dư cuối: file chỉ có ngày (0 giờ VN) thì tính hết ngày đó. */
export function closingCutoff(at: Date): Date {
  const midnight = new Date(`${vnDateOf(at)}T00:00:00+07:00`).getTime();
  return at.getTime() === midnight ? new Date(midnight + DAY_MS - 1) : at;
}

/** Khoảng thời gian (±2 ngày) để tìm dòng đã có, như import V1. */
export function statementWindow(rows: ParsedStatementRow[]): {
  from: Date;
  to: Date;
} {
  const times = rows.map((r) => r.transactedAt.getTime());
  return {
    from: new Date(Math.min(...times) - WINDOW_DAYS * DAY_MS),
    to: new Date(Math.max(...times) + WINDOW_DAYS * DAY_MS),
  };
}

const money = (v: number): string => v.toFixed(2);
const sameMoney = (a: string | number | null | undefined, b: number | null) =>
  (a == null ? null : Number(a)) === (b == null ? null : Number(b));
const sameTime = (a: Date | null | undefined, b: Date | null) =>
  (a ? new Date(a).getTime() : null) === (b ? b.getTime() : null);

/** Dòng tiền theo chiều của dòng sao kê: có tiền vào là phiếu thu. */
export function amountsOf(r: ParsedStatementRow): {
  voucherType: 'RECEIPT' | 'PAYMENT';
  amount: string;
} {
  return {
    voucherType: r.creditAmount > 0 ? 'RECEIPT' : 'PAYMENT',
    amount: money(Math.max(r.creditAmount, r.debitAmount)),
  };
}

/** File chỉ có ngày (0 giờ VN), trong khi dòng đã có cùng ngày đó và có giờ: giữ giờ đang lưu. */
const losesTimeOfDay = (
  current: Date | null | undefined,
  next: Date,
  vnDate: (at: Date) => string,
) =>
  !!current &&
  vnDate(new Date(current)) === vnDate(next) &&
  next.getTime() === new Date(`${vnDate(next)}T00:00:00+07:00`).getTime();

/**
 * Áp dữ liệu file mới lên dòng đã có (như import V1: thời điểm, số tiền, số dư, diễn giải, đối ứng, số thứ tự).
 * Ô trống trong file không xóa dữ liệu đang có.
 * Trả `true` nếu có thay đổi. Nhãn quản trị (ghi chú, đối tác, chi nhánh, phân loại) giữ nguyên.
 */
export function applyStatementChanges(
  row: CashflowVoucherManagement,
  r: ParsedStatementRow,
  vnDate: (at: Date) => string,
): boolean {
  let changed = false;
  const set = <K extends keyof CashflowVoucherManagement>(
    key: K,
    value: CashflowVoucherManagement[K],
    same: boolean,
  ) => {
    if (!same) {
      row[key] = value;
      changed = true;
    }
  };
  set(
    'transactedAt',
    r.transactedAt,
    sameTime(row.transactedAt, r.transactedAt) ||
      losesTimeOfDay(row.transactedAt, r.transactedAt, vnDate),
  );
  if (r.efdDate) set('efdDate', r.efdDate, sameTime(row.efdDate, r.efdDate));
  set(
    'debitAmount',
    money(r.debitAmount),
    sameMoney(row.debitAmount, r.debitAmount),
  );
  set(
    'creditAmount',
    money(r.creditAmount),
    sameMoney(row.creditAmount, r.creditAmount),
  );
  if (r.balance != null) {
    set('balance', String(r.balance), sameMoney(row.balance, r.balance));
  }
  for (const key of [
    'description',
    'correspondentName',
    'correspondentAccount',
    'correspondentBank',
    'seqNo',
  ] as const) {
    if (r[key] != null) set(key, r[key], row[key] === r[key]);
  }
  if (r.stt != null) set('stt', r.stt, row.stt === r.stt);
  if (changed) {
    Object.assign(row, amountsOf(r), { transDate: vnDate(row.transactedAt) });
  }
  return changed;
}
