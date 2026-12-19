import { vnDateOf } from '../helpers/statement-import.helper';
import type { ParsedStatementRow } from './statement.types';
import type { PlannedRow } from './statement-import.planner';

/** Chỗ số dư trong file không nối tiếp: thường do thiếu, thừa hoặc sai số tiền ở một dòng. */
export interface BalanceBreak {
  fileIndex: number;
  row: number;
  expected: number;
  actual: number;
}

export interface FileBalances {
  breaks: BalanceBreak[];
  /** Số dư sau giao dịch cuối cùng theo file; `null` khi file không có số dư ở dòng cuối. */
  fileClosing: number | null;
  closingAt: Date | null;
}

/** Số hệ thống tự cộng: số dư đầu kỳ (từ ngày `periodDate`) + phát sinh đã có trong DB tới `closingAt`. */
export interface SystemBalance {
  periodDate: string;
  amount: number;
}

const round = (v: number) => Math.round(v * 100) / 100;
const net = (r: {
  creditAmount?: number | string | null;
  debitAmount?: number | string | null;
}) => Number(r.creditAmount || 0) - Number(r.debitAmount || 0);

/** Dò theo thứ tự đã cho: số dư dòng sau = số dư dòng trước + phát sinh ở giữa. */
function findBreaks(
  rows: ParsedStatementRow[],
  fileIndex: number,
): BalanceBreak[] {
  const breaks: BalanceBreak[] = [];
  let last: number | null = null;
  let moved = 0;
  for (const r of rows) {
    moved += net(r);
    if (r.balance === null) continue;
    if (last !== null && round(last + moved) !== round(r.balance)) {
      breaks.push({
        fileIndex,
        row: r.rowNumber ?? 0,
        expected: round(last + moved),
        actual: round(r.balance),
      });
    }
    last = r.balance;
    moved = 0;
  }
  return breaks;
}

/**
 * Đưa các dòng về thứ tự cũ tới mới. Không sắp theo giờ vì nhiều giao dịch trùng giây: thử cả hai chiều của file và
 * lấy chiều ít đứt quãng hơn; hòa thì theo ngày của dòng đầu và dòng cuối.
 */
function chronological(rows: ParsedStatementRow[], fileIndex: number) {
  const reversed = [...rows].reverse();
  const forward = findBreaks(rows, fileIndex);
  const backward = findBreaks(reversed, fileIndex);
  const descending =
    rows.length > 1 &&
    rows[0].transactedAt > rows[rows.length - 1].transactedAt;
  const useReversed =
    backward.length === forward.length
      ? descending
      : backward.length < forward.length;
  return useReversed
    ? { rows: reversed, breaks: backward }
    : { rows, breaks: forward };
}

/** Kiểm số dư trong file: có nối tiếp không, và số dư của giao dịch cuối cùng xét trên mọi file. */
export function checkFileBalances(files: ParsedStatementRow[][]): FileBalances {
  const result: FileBalances = {
    breaks: [],
    fileClosing: null,
    closingAt: null,
  };
  files.forEach((fileRows, i) => {
    const { rows, breaks } = chronological(fileRows, i);
    result.breaks.push(...breaks);
    const last = rows[rows.length - 1];
    if (!last || last.balance === null) return;
    if (!result.closingAt || last.transactedAt >= result.closingAt) {
      result.fileClosing = round(last.balance);
      result.closingAt = last.transactedAt;
    }
  });
  return result;
}

/**
 * Số dư tự cộng tại `closingAt` nếu import: thêm dòng mới và chênh lệch của dòng cập nhật. Dòng nghi trùng chưa tính,
 * vì người dùng quyết định sau. `null` khi chưa nhập số dư đầu kỳ hoặc file không có số dư.
 */
export function projectBalance(
  system: SystemBalance | null,
  plan: PlannedRow[],
  closingAt: Date | null,
): number | null {
  if (!system || !closingAt) return null;
  const inRange = (at: Date) =>
    at <= closingAt && vnDateOf(at) >= system.periodDate;
  let total = system.amount;
  for (const p of plan) {
    if (p.status === 'UPDATE' && p.existing) {
      if (inRange(p.existing.transactedAt)) total -= net(p.existing);
      if (inRange(p.row.transactedAt)) total += net(p.row);
    } else if (p.status === 'NEW' && inRange(p.row.transactedAt)) {
      total += net(p.row);
    }
  }
  return round(total);
}
