/**
 * OPENING: sao kê đầu tiên không nối với số dư đầu kỳ đã nhập. BETWEEN: thiếu trong khoảng `fromDate`..`toDate`.
 * WITHIN_DAY: thiếu ngay trong một ngày.
 */
export type StatementGapKind = 'OPENING' | 'BETWEEN' | 'WITHIN_DAY';

export interface StatementGap {
  kind: StatementGapKind;
  fromDate: string;
  toDate: string;
  /** Thu − chi của phần thiếu; `null` khi không xác định được chắc chắn. */
  amount: number | null;
}

/** NO_BALANCE: không dòng nào có số dư theo ngân hàng nên không dò được. */
export interface StatementGapReport {
  status: 'COMPLETE' | 'GAPS' | 'NO_BALANCE';
  gaps: StatementGap[];
}

export interface GapRow {
  /** Ngày giao dịch VN, YYYY-MM-DD. */
  date: string;
  /** Thu − chi. */
  net: number;
  /** Số dư sau giao dịch do ngân hàng ghi. */
  balance: number | null;
}

export interface GapOpening {
  periodDate: string;
  amount: number;
}

const cents = (v: number) => Math.round(v * 100);
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const removeOne = (values: number[], value: number) => {
  const i = values.indexOf(value);
  if (i >= 0) values.splice(i, 1);
};

/**
 * Số dư đầu và cuối của một ngày, không phụ thuộc thứ tự dòng: số dư trước của dòng này khớp số dư sau của dòng kia thì
 * triệt tiêu. Ngày liền mạch còn đúng một đầu một cuối; ngày về lại số dư cũ thì không còn gì.
 */
function dayEnds(rows: GapRow[]) {
  const left = new Map<number, number>();
  const nodes = new Set<number>();
  for (const r of rows) {
    const after = cents(r.balance as number);
    const before = after - cents(r.net);
    left.set(before, (left.get(before) ?? 0) + 1);
    left.set(after, (left.get(after) ?? 0) - 1);
    nodes.add(before).add(after);
  }
  const starts: number[] = [];
  const ends: number[] = [];
  for (const [value, n] of left) {
    for (let i = 0; i < n; i += 1) starts.push(value);
    for (let i = 0; i < -n; i += 1) ends.push(value);
  }
  return { starts, ends, nodes };
}

/** Đoạn đang đứt, chưa biết chắc số dư nào nối với số dư nào: cộng dồn tới khi nối lại được. */
interface OpenBreak {
  from: string;
  to: string;
  starts: number[];
  ends: number[];
  kind?: StatementGapKind;
  /** Biết chắc số tiền thiếu. */
  certain: boolean;
}

const newBreak = (date: string, kind?: StatementGapKind): OpenBreak => ({
  from: date,
  to: date,
  starts: [],
  ends: [],
  kind,
  certain: true,
});

/**
 * Dò khoảng thiếu sao kê của một tài khoản bằng số dư ngân hàng ghi trên từng dòng: số dư cuối ngày trước phải là số dư
 * đầu ngày sau. So theo ngày vì nhiều giao dịch trùng giây, xếp theo giờ sẽ báo nhầm. Dòng không có số dư (nhập tay)
 * được trừ vào phần thiếu. Không phát hiện được đoạn thiếu có tổng thu bằng tổng chi.
 */
export function findStatementGaps(
  input: GapRow[],
  opening: GapOpening | null,
): StatementGapReport {
  const days = new Map<string, GapRow[]>();
  for (const r of input) {
    if (opening && r.date < opening.periodDate) continue;
    const list = days.get(r.date);
    if (list) list.push(r);
    else days.set(r.date, [r]);
  }

  const gaps: StatementGap[] = [];
  let seenBalance = false;
  let day = opening?.periodDate ?? '';
  let exits = opening ? [cents(opening.amount)] : [];
  // Ngày đầu đi vòng về số dư cũ mà chưa có số dư đầu kỳ: điểm cuối là một trong các số dư của ngày đó.
  let loop: Set<number> | null = null;
  let current = newBreak(day, opening ? 'OPENING' : undefined);
  /** Tổng thu − chi của các dòng không có số dư kể từ chỗ nối gần nhất. */
  let unbalanced = 0;

  const close = () => {
    const missing = sum(current.starts) - sum(current.ends) - unbalanced;
    if (current.starts.length && (missing !== 0 || !current.certain)) {
      const { from, to, kind, certain } = current;
      gaps.push({
        kind: kind ?? (from === to ? 'WITHIN_DAY' : 'BETWEEN'),
        fromDate: from,
        toDate: to,
        amount: certain ? missing / 100 : null,
      });
    }
  };

  for (const date of [...days.keys()].sort()) {
    const rows = days.get(date) as GapRow[];
    const known = rows.filter((r) => r.balance !== null);
    const dayUnbalanced = sum(
      rows.filter((r) => r.balance === null).map((r) => cents(r.net)),
    );
    if (!known.length) {
      unbalanced += dayUnbalanced;
      continue;
    }
    const { starts, ends, nodes } = dayEnds(known);

    if (!seenBalance && !opening) {
      // Chưa có số dư đầu kỳ: không biết dòng đầu tiên là dòng nào khi ngày đầu bị đứt.
      current = { ...newBreak(date), certain: starts.length <= 1 };
      current.starts = starts.slice(1);
      loop = starts.length ? null : nodes;
      unbalanced = dayUnbalanced;
    } else {
      if (loop) {
        const last = loop;
        exits = [starts.find((v) => last.has(v)) ?? [...last][0]];
        loop = null;
      }
      let from = date;
      let link = exits.find((v) => starts.includes(v));
      if (link === undefined) {
        // Số dư hôm trước nằm giữa chuỗi của ngày này: ngày đi vòng, hoặc bị đứt sau khi đi vòng.
        link = exits.find((v) => nodes.has(v));
        if (link !== undefined) {
          if (starts.length) from = day;
          starts.push(link);
          ends.push(link);
        }
      }
      if (link === undefined) {
        unbalanced += dayUnbalanced;
        current.ends.push(...exits);
        current.starts.push(...starts);
        current.to = date;
      } else {
        removeOne(exits, link);
        removeOne(starts, link);
        current.ends.push(...exits);
        close();
        unbalanced = dayUnbalanced;
        current = { ...newBreak(from), to: date, starts };
      }
    }
    seenBalance = true;
    day = date;
    exits = ends;
    // Còn một điểm cuối: mọi chỗ đứt tới ngày này đã tính được số tiền.
    if (exits.length === 1 && current.starts.length) {
      close();
      unbalanced = 0;
      current = newBreak(date);
    }
  }
  current.certain = false;
  close();

  if (!seenBalance) return { status: 'NO_BALANCE', gaps: [] };
  return { status: gaps.length ? 'GAPS' : 'COMPLETE', gaps };
}
