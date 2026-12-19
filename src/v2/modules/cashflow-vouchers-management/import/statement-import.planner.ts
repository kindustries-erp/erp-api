import type { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import {
  applyStatementChanges,
  dedupeKeyOf,
  isNearInTime,
  statementKey,
  vnDateOf,
} from '../helpers/statement-import.helper';
import type { ParsedStatementRow } from './statement.types';

/**
 * NEW: ghi mới. UPDATE: dòng đã có, dữ liệu ngân hàng thay đổi. DUPLICATE: đã có, không đổi (trong DB hoặc ở file khác
 * cùng lần). SUSPECT: khác khóa nhưng cùng ngày, chiều và số tiền với một dòng khác mà không đủ căn cứ kết luận.
 */
export type PlannedStatus = 'NEW' | 'UPDATE' | 'DUPLICATE' | 'SUSPECT';

export interface PlannedRow {
  /** Khóa khử trùng sẽ lưu (dòng mới) hoặc khóa của dòng đã có. */
  key: string;
  fileIndex: number;
  row: ParsedStatementRow;
  status: PlannedStatus;
  existing?: CashflowVoucherManagement;
  /** Dòng DB bị nghi trùng; không có khi nghi trùng với dòng ở file khác cùng lần. */
  suspectOf?: CashflowVoucherManagement;
}

type Amounts = {
  debitAmount?: number | string | null;
  creditAmount?: number | string | null;
};
type Draft = Omit<PlannedRow, 'status' | 'key'> & {
  status?: PlannedStatus;
  key?: string;
};

const debit = (r: Amounts) => Number(r.debitAmount || 0);
const credit = (r: Amounts) => Number(r.creditAmount || 0);
const sameAmounts = (a: Amounts, b: Amounts) =>
  debit(a) === debit(b) && credit(a) === credit(b);

const groupBy = <T>(items: T[], keyOf: (item: T) => string) => {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  }
  return map;
};

/**
 * Gộp các file chọn cùng lần: dòng lặp trong một file là các giao dịch khác nhau, còn lặp giữa các file là cùng một
 * giao dịch. Nhận dạng gồm cả số tiền (tiền gốc và phí có thể chung số tham chiếu) và ngày gần nhau (số phiếu dùng lại).
 */
function mergeFiles(files: ParsedStatementRow[][]): Draft[] {
  const seen = new Map<
    string,
    { at: Date; fileIndex: number; matchedBy: number }[]
  >();
  return files.flatMap((rows, fileIndex) => {
    const count = new Map<string, number>();
    return rows.map((row): Draft => {
      const base = statementKey(row);
      const id = `${base}|${debit(row)}|${credit(row)}`;
      const n = count.get(id) ?? 0;
      count.set(id, n + 1);
      const others = seen.get(id) ?? [];
      const twin = others.find(
        (o) =>
          o.fileIndex !== fileIndex &&
          o.matchedBy !== fileIndex &&
          isNearInTime(o.at, row.transactedAt),
      );
      if (twin) {
        twin.matchedBy = fileIndex;
        return {
          fileIndex,
          row,
          status: 'DUPLICATE',
          key: dedupeKeyOf(base, n),
        };
      }
      others.push({ at: row.transactedAt, fileIndex, matchedBy: fileIndex });
      seen.set(id, others);
      return { fileIndex, row };
    });
  });
}

/** Ghép dòng file với dòng DB cùng khóa nội dung và gần ngày: khớp số tiền trước, rồi mới coi là sửa số tiền. */
function matchExisting(
  drafts: Draft[],
  existing: CashflowVoucherManagement[],
): Set<CashflowVoucherManagement> {
  const used = new Set<CashflowVoucherManagement>();
  const link = (d: Draft, e: CashflowVoucherManagement) => {
    d.existing = e;
    used.add(e);
  };
  const byKey = groupBy(existing, (e) => statementKey(e));
  const pending = drafts.filter((d) => !d.status);
  for (const [key, group] of groupBy(pending, (d) => statementKey(d.row))) {
    const pool = byKey.get(key) ?? [];
    for (const d of group) {
      const hit = pool.find(
        (e) =>
          !used.has(e) &&
          sameAmounts(e, d.row) &&
          isNearInTime(e.transactedAt, d.row.transactedAt),
      );
      if (hit) link(d, hit);
    }
    for (const isCredit of [true, false]) {
      const left = group.filter(
        (d) => !d.existing && credit(d.row) > 0 === isCredit,
      );
      if (left.length !== 1) continue;
      const free = pool.filter(
        (e) =>
          !used.has(e) &&
          credit(e) > 0 === isCredit &&
          isNearInTime(e.transactedAt, left[0].row.transactedAt),
      );
      if (free.length === 1) link(left[0], free[0]);
    }
  }
  return used;
}

const dayAmountKey = (date: string, r: Amounts) =>
  `${date}|${debit(r)}|${credit(r)}`;

/** Nghi trùng: cùng ngày, chiều, số tiền và ít nhất một bên không có số tham chiếu hoặc là dòng nhập tay. */
function markSuspects(
  drafts: Draft[],
  unmatched: CashflowVoucherManagement[],
): void {
  const pool = groupBy(unmatched, (e) =>
    dayAmountKey(vnDateOf(e.transactedAt), e),
  );
  const fromFiles = new Map<string, Draft[]>();
  for (const d of drafts) {
    if (d.status || d.existing) continue;
    const key = dayAmountKey(vnDateOf(d.row.transactedAt), d.row);
    const candidates = pool.get(key) ?? [];
    const at = candidates.findIndex(
      (e) =>
        !d.row.referenceNumber || !e.referenceNumber || e.source === 'MANUAL',
    );
    if (at >= 0) {
      d.status = 'SUSPECT';
      [d.suspectOf] = candidates.splice(at, 1);
      continue;
    }
    const others = fromFiles.get(key) ?? [];
    const twin = others.findIndex(
      (o) =>
        o.fileIndex !== d.fileIndex &&
        // Cùng khóa đã được gộp theo số lần lặp ở `mergeFiles`.
        statementKey(o.row) !== statementKey(d.row) &&
        (!d.row.referenceNumber || !o.row.referenceNumber),
    );
    if (twin >= 0) {
      d.status = 'SUSPECT';
      others.splice(twin, 1);
      continue;
    }
    fromFiles.set(key, [...others, d]);
  }
}

/**
 * Quyết định việc làm với từng dòng sao kê. Hàm thuần, không sửa `existing`; bước xem trước và bước ghi dùng chung
 * nên luôn cho cùng kết quả trên cùng dữ liệu. `files` là các dòng đã đọc, theo từng file.
 */
export function planImport(
  files: ParsedStatementRow[][],
  existing: CashflowVoucherManagement[],
): PlannedRow[] {
  const drafts = mergeFiles(files);
  const used = matchExisting(drafts, existing);
  markSuspects(
    drafts,
    existing.filter((e) => !used.has(e)),
  );

  const taken = new Set(existing.map((e) => e.dedupeKey ?? statementKey(e)));
  const freeKey = (row: ParsedStatementRow) => {
    const base = statementKey(row);
    let n = 0;
    while (taken.has(dedupeKeyOf(base, n))) n += 1;
    const key = dedupeKeyOf(base, n);
    taken.add(key);
    return key;
  };
  return drafts.map((d) => {
    if (d.existing) {
      const copy = { ...d.existing } as CashflowVoucherManagement;
      const changed = applyStatementChanges(copy, d.row, vnDateOf);
      return {
        ...d,
        key: d.existing.dedupeKey ?? statementKey(d.row),
        status: changed ? 'UPDATE' : 'DUPLICATE',
      };
    }
    return { ...d, key: d.key ?? freeKey(d.row), status: d.status ?? 'NEW' };
  });
}

export interface StatementChange {
  field: string;
  from: string | null;
  to: string | null;
}

const CHANGE_FIELDS = [
  'transactedAt',
  'debitAmount',
  'creditAmount',
  'balance',
  'description',
  'correspondentName',
  'correspondentAccount',
  'correspondentBank',
] as const;

const asText = (value: string | Date | null | undefined) =>
  value instanceof Date ? value.toISOString() : (value ?? null);

/** Các trường ngân hàng của dòng đã có sẽ đổi khi ghi dòng `UPDATE`. */
export function changesOf(p: PlannedRow): StatementChange[] {
  if (!p.existing) return [];
  const before = p.existing;
  const after = { ...before } as CashflowVoucherManagement;
  applyStatementChanges(after, p.row, vnDateOf);
  return CHANGE_FIELDS.filter((f) => before[f] !== after[f]).map((field) => ({
    field,
    from: asText(before[field]),
    to: asText(after[field]),
  }));
}
