/** So dòng sổ nợ của một vụ việc trước và sau khi đồng bộ lại. Hàm thuần cho script. */
export interface DebtSnapshotRow {
  direction: string;
  party_type: string;
  /** Khóa dòng trong vụ việc: '' là dòng gốc, khác rỗng là NCC gia công. */
  party_key: string;
  party_code: string | null;
  original_amount: string | number;
  settled_amount: string | number;
  balance_amount: string | number;
  status: string;
  excluded: boolean;
  due_base_date: string | null;
  branch_id: string | null;
}

export interface DebtChange {
  direction: string;
  partyType: string;
  partyKey: string;
  before: DebtSnapshotRow | null;
  after: DebtSnapshotRow | null;
  /** Tên cột đổi giá trị; `row` khi thêm hoặc mất cả dòng. */
  fields: string[];
}

const AMOUNTS = [
  'original_amount',
  'settled_amount',
  'balance_amount',
] as const;
const OTHERS = [
  'party_code',
  'status',
  'excluded',
  'due_base_date',
  'branch_id',
] as const;

const keyOf = (r: DebtSnapshotRow) =>
  `${r.direction}|${r.party_type}|${r.party_key ?? ''}`;

export function diffDebtRows(
  before: DebtSnapshotRow[],
  after: DebtSnapshotRow[],
): DebtChange[] {
  const a = new Map(before.map((r) => [keyOf(r), r]));
  const b = new Map(after.map((r) => [keyOf(r), r]));
  const changes: DebtChange[] = [];
  for (const key of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const prev = a.get(key) ?? null;
    const next = b.get(key) ?? null;
    const fields =
      prev && next
        ? [
            ...AMOUNTS.filter((f) => Number(prev[f]) !== Number(next[f])),
            ...OTHERS.filter((f) => prev[f] !== next[f]),
          ]
        : ['row'];
    if (!fields.length) continue;
    const [direction, partyType, ...rest] = key.split('|');
    changes.push({
      direction,
      partyType,
      partyKey: rest.join('|'),
      before: prev,
      after: next,
      fields,
    });
  }
  return changes;
}

/** Tổng đã trả/đã thu của các dòng chưa VOID theo chiều nợ (để kiểm việc chuyển phân bổ không làm đổi tổng). */
export function liveSettled(
  rows: DebtSnapshotRow[],
  direction: string,
): number {
  return rows
    .filter((r) => r.direction === direction && r.status !== 'VOID')
    .reduce((sum, r) => sum + Number(r.settled_amount), 0);
}

/** Số dư còn hiệu lực theo chiều nợ, cùng điều kiện với lớp đọc (từ ngày mốc). */
export function liveBalance(
  rows: DebtSnapshotRow[],
  direction: string,
  from: string,
): number {
  return rows
    .filter(
      (r) =>
        r.direction === direction &&
        r.status !== 'VOID' &&
        !r.excluded &&
        !!r.due_base_date &&
        r.due_base_date >= from,
    )
    .reduce((sum, r) => sum + Number(r.balance_amount), 0);
}
