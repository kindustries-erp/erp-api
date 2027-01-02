import type {
  C12Row,
  ChangeRow,
  CompareRow,
  CompareStatus,
  Contribution,
  InsurancePerson,
} from '../social-insurance.types';

/** Cơ quan BHXH làm tròn từng quỹ khác ERP vài đồng, không coi là lệch. */
const ROUNDING = 10;

const nameKey = (name: string) =>
  name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

interface C12Person extends C12Row {
  employeeId: string | null;
}

/**
 * Nối dòng C12 với nhân viên: theo mã số BHXH, rồi CCCD, cuối cùng là họ tên khi chỉ có đúng một người tên đó.
 * Dòng đã có mã số của người khác thì không nối theo tên.
 */
export function matchC12(
  rows: C12Row[],
  people: (InsurancePerson & { fullName: string })[],
): C12Person[] {
  const byCode = new Map(people.flatMap((p) => (p.code ? [[p.code, p]] : [])));
  const byId = new Map(
    people.flatMap((p) => (p.nationalId ? [[p.nationalId, p]] : [])),
  );
  return rows.map((row) => {
    const sure =
      (row.code && byCode.get(row.code)) ||
      (row.nationalId && byId.get(row.nationalId));
    if (sure) return { ...row, employeeId: sure.employeeId };
    const sameName = people.filter(
      (p) =>
        nameKey(p.fullName) === nameKey(row.fullName) &&
        !(row.code && p.code) &&
        !(row.nationalId && p.nationalId),
    );
    return {
      ...row,
      employeeId: sameName.length === 1 ? sameName[0].employeeId : null,
    };
  });
}

/** Một người có thể có nhiều dòng (đóng trong tháng, truy thu): cộng tiền, lấy mức đóng cao nhất. */
function groupRows(rows: C12Person[]): Map<string, C12Person> {
  const groups = new Map<string, C12Person>();
  for (const row of rows) {
    const key =
      row.employeeId ??
      `c12:${row.code ?? row.nationalId ?? nameKey(row.fullName)}`;
    const old = groups.get(key);
    groups.set(
      key,
      old
        ? {
            ...old,
            base: Math.max(old.base, row.base),
            amount: old.amount + row.amount,
          }
        : row,
    );
  }
  return groups;
}

function statusOf(ours: Contribution, c12: C12Person | undefined) {
  if (!c12) return 'MISSING';
  if (c12.base !== ours.base) return 'BASE_DIFF';
  return Math.abs(c12.amount - ours.total) > ROUNDING ? 'AMOUNT_DIFF' : 'MATCH';
}

/** So từng người; `rows` là `null` khi tháng này chưa nạp C12. */
export function compareC12(
  ours: Contribution[],
  rows: C12Person[] | null,
  names: Map<string, string>,
  notes: Record<string, string>,
): CompareRow[] {
  const theirs = groupRows(rows ?? []);
  const own = ours.map((c): CompareRow => {
    const c12 = theirs.get(c.employeeId);
    theirs.delete(c.employeeId);
    const status: CompareStatus | null = rows ? statusOf(c, c12) : null;
    return {
      ...c,
      key: c.employeeId,
      status,
      c12Base: c12?.base ?? null,
      c12Amount: c12?.amount ?? null,
      difference: rows ? (c12?.amount ?? 0) - c.total : null,
      note: notes[c.employeeId] ?? null,
    };
  });
  const extra = [...theirs].map(
    ([key, c12]): CompareRow => ({
      key,
      status: 'EXTRA',
      employeeId: c12.employeeId,
      employeeCode: c12.employeeId ? (names.get(c12.employeeId) ?? null) : null,
      fullName: c12.fullName,
      code: c12.code,
      base: null,
      employee: null,
      employer: null,
      total: null,
      c12Base: c12.base,
      c12Amount: c12.amount,
      difference: c12.amount,
      note: notes[key] ?? null,
    }),
  );
  return [...own, ...extra];
}

/** Lao động tăng, giảm và người đổi mức đóng so với tháng trước. */
export function changesOf(
  before: Contribution[],
  after: Contribution[],
): ChangeRow[] {
  const old = new Map(before.map((c) => [c.employeeId, c]));
  const row = (
    kind: ChangeRow['kind'],
    { employeeId, employeeCode, fullName, code }: Contribution,
    from: number,
    to: number,
  ): ChangeRow => ({
    kind,
    employeeId,
    employeeCode,
    fullName,
    code,
    before: from,
    after: to,
  });
  const changes = after.flatMap((c) => {
    const was = old.get(c.employeeId);
    old.delete(c.employeeId);
    if (!was) return [row('INCREASE', c, 0, c.base)];
    return was.base === c.base ? [] : [row('BASE_CHANGE', c, was.base, c.base)];
  });
  return [
    ...changes,
    ...[...old.values()].map((c) => row('DECREASE', c, c.base, 0)),
  ];
}
