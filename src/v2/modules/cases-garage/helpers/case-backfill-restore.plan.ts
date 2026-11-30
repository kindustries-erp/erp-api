/**
 * File giá trị cũ của backfill vụ việc và cách khôi phục từ file đó. Hàm thuần; script chỉ đọc
 * ghi DB theo các câu SQL dựng ở đây.
 */
import {
  CASE_QUOTE_COLUMNS,
  LINE_QUOTE_COLUMNS,
} from './case-quote-backfill.plan';

type Row = Record<string, unknown>;
type Table = 'cases_garage' | 'case_lines_garage';

export interface RestoreRow {
  id: string;
  /** Giá trị trước backfill: các cột backfill ghi và `source_snapshot`. */
  old: Row;
  /** Giá trị ngay sau backfill; `null` với file cũ (không kiểm được dòng đã bị sửa sau đó). */
  after: Row | null;
  /** Cột file không có vì được thêm sau lần backfill đó; đã điền giá trị mặc định vào `old`, `after`. */
  defaulted: string[];
}

export interface ParsedBackfillRecord {
  database: string | null;
  cases: RestoreRow[];
  lines: RestoreRow[];
}

export type RestoreState =
  | 'SAFE'
  | 'RESTORED'
  | 'CONFLICT'
  | 'MISSING'
  | 'UNVERIFIED';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Khóa chỉ để người đọc nhận ra dòng, không ghi lại vào DB. */
const LABEL_KEYS = new Set(['id', 'case_code', 'after']);

/** Bản file hiện hành: đủ mọi cột. Bản cũ hơn được thiếu các cột trong `LATER_COLUMN_DEFAULTS`. */
const RECORD_VERSION = 3;

/** Cột thêm vào bảng sau khi đã có file giá trị cũ, với giá trị mặc định của migration. */
const LATER_COLUMN_DEFAULTS: Record<Table, Row> = {
  cases_garage: { kgara_commission_amount: '0.00' },
  case_lines_garage: {},
};

const restoredColumns = (columns: Record<string, string>): string[] => [
  ...Object.values(columns),
  'source_snapshot',
];

const pick = (row: Row, keys: string[]): Row =>
  Object.fromEntries(keys.map((k) => [k, row[k]]));

const stable = (v: unknown): string =>
  JSON.stringify(v ?? null, (_k, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(
          Object.entries(x).sort(([a], [b]) => a.localeCompare(b)),
        )
      : x,
  );

interface RowSet {
  before: Row[];
  after: Row[];
}

/** Chỉ giữ dòng thật sự đổi, tính cả dòng chỉ đổi `source_snapshot`. */
type RecordRow = Row & { id: string; after: Row };

function changedRows(
  columns: Record<string, string>,
  set: RowSet,
): RecordRow[] {
  const keys = restoredColumns(columns);
  const afterById = new Map(set.after.map((r) => [r.id, r]));
  return set.before.flatMap((before) => {
    const after = afterById.get(before.id);
    if (!after) {
      throw new Error(`Không đọc lại được dòng ${String(before.id)}.`);
    }
    const old = pick(before, keys);
    const next = pick(after, keys);
    if (stable(old) === stable(next)) return [];
    const label = before.case_code ? { case_code: before.case_code } : {};
    return [{ id: before.id as string, ...label, ...old, after: next }];
  });
}

export function buildBackfillRecord(
  meta: { database: string; createdAt: Date },
  cases: RowSet,
  lines: RowSet,
) {
  return {
    version: RECORD_VERSION,
    database: meta.database,
    createdAt: meta.createdAt.toISOString(),
    cases: changedRows(CASE_QUOTE_COLUMNS, cases),
    lines: changedRows(LINE_QUOTE_COLUMNS, lines),
  };
}

const isObject = (v: unknown): v is Row =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function parseValues(value: unknown, keys: string[], where: string): Row {
  if (!isObject(value)) throw new Error(`${where}: không phải object.`);
  const missing = keys.filter((k) => !(k in value));
  const unknown = Object.keys(value).filter(
    (k) => !keys.includes(k) && !LABEL_KEYS.has(k),
  );
  if (missing.length || unknown.length) {
    throw new Error(
      `${where}: thiếu cột [${missing.join(', ')}], cột lạ [${unknown.join(', ')}].`,
    );
  }
  return pick(value, keys);
}

function parseRows(
  input: unknown,
  columns: Record<string, string>,
  name: string,
  defaults: Row,
): RestoreRow[] {
  if (!Array.isArray(input)) throw new Error(`File thiếu mảng ${name}.`);
  const keys = restoredColumns(columns);
  return input.map((item: unknown, index) => {
    const where = `${name}[${index}]`;
    if (!isObject(item) || !UUID.test(String(item.id))) {
      throw new Error(`${where}: id không phải UUID.`);
    }
    const after: unknown = item.after;
    // Chỉ điền khi cả giá trị cũ lẫn giá trị sau đều không có cột: dòng ghi trước khi có cột.
    const defaulted = Object.keys(defaults).filter(
      (k) => !(k in item) && !(isObject(after) && k in after),
    );
    const filled = Object.fromEntries(defaulted.map((k) => [k, defaults[k]]));
    const fill = (value: unknown): unknown =>
      isObject(value) ? { ...value, ...filled } : value;
    return {
      id: String(item.id),
      old: parseValues(fill(item), keys, where),
      after:
        after === undefined
          ? null
          : parseValues(fill(after), keys, `${where}.after`),
      defaulted,
    };
  });
}

export function parseBackfillRecord(input: unknown): ParsedBackfillRecord {
  if (!isObject(input)) throw new Error('File giá trị cũ không hợp lệ.');
  const older = input.version !== RECORD_VERSION;
  const defaultsOf = (table: Table): Row =>
    older ? LATER_COLUMN_DEFAULTS[table] : {};
  return {
    database: typeof input.database === 'string' ? input.database : null,
    cases: parseRows(
      input.cases,
      CASE_QUOTE_COLUMNS,
      'cases',
      defaultsOf('cases_garage'),
    ),
    lines: parseRows(
      input.lines,
      LINE_QUOTE_COLUMNS,
      'lines',
      defaultsOf('case_lines_garage'),
    ),
  };
}

/**
 * `$1` = id, `$2` = JSON giá trị cần so hoặc cần ghi. `jsonb_populate_record` ép đúng kiểu cột
 * (numeric, jsonb, boolean) nên không so chuỗi. Không đụng `updated_at`.
 */
export function buildRestoreSql(
  table: Table,
  columns: Record<string, string>,
): { matches: string; update: string } {
  const keys = restoredColumns(columns);
  const source = `jsonb_populate_record(NULL::${table}, $2::jsonb) r`;
  const row = (alias: string) => keys.map((k) => `${alias}.${k}`).join(', ');
  return {
    matches: `SELECT ROW(${row('t')}) IS NOT DISTINCT FROM ROW(${row('r')}) AS same FROM ${table} t, ${source} WHERE t.id = $1`,
    update: `UPDATE ${table} AS t SET ${keys.map((k) => `${k} = r.${k}`).join(', ')} FROM ${source} WHERE t.id = $1`,
  };
}

/** So riêng các cột thêm sau với giá trị mặc định đã điền; `$2` là `old` của dòng. */
export function buildUnchangedColumnsSql(
  table: Table,
  columns: string[],
): string {
  const row = (alias: string) => columns.map((k) => `${alias}.${k}`).join(', ');
  return `SELECT ROW(${row('t')}) IS NOT DISTINCT FROM ROW(${row('r')}) AS same FROM ${table} t, jsonb_populate_record(NULL::${table}, $2::jsonb) r WHERE t.id = $1`;
}

export function classifyRestoreRow(input: {
  exists: boolean;
  matchesOld: boolean;
  matchesAfter: boolean | null;
  /** Cột thêm sau lần backfill đã khác mặc định: dòng đã được ghi lại sau đó. */
  changedLater?: boolean;
}): RestoreState {
  if (!input.exists) return 'MISSING';
  if (input.matchesOld) return 'RESTORED';
  if (input.changedLater) return 'CONFLICT';
  if (input.matchesAfter === null) return 'UNVERIFIED';
  return input.matchesAfter ? 'SAFE' : 'CONFLICT';
}

/** Lý do không được ghi; rỗng là được ghi. */
export function planRestoreGate(input: {
  recordDatabase: string | null;
  currentDatabase: string;
  counts: Record<RestoreState, number>;
  skipConflicts: boolean;
  allowUnverified: boolean;
}): string[] {
  const errors: string[] = [];
  const { counts, recordDatabase, currentDatabase } = input;
  if (recordDatabase && recordDatabase !== currentDatabase) {
    errors.push(
      `File thuộc DB "${recordDatabase}", đang kết nối "${currentDatabase}".`,
    );
  }
  if (counts.CONFLICT + counts.MISSING > 0 && !input.skipConflicts) {
    errors.push(
      `Có ${counts.CONFLICT} dòng đã bị sửa sau backfill và ${counts.MISSING} dòng không còn. ` +
        'Xem lại; --skip-conflicts để chỉ khôi phục các dòng còn lại.',
    );
  }
  if (counts.UNVERIFIED > 0 && !input.allowUnverified) {
    errors.push(
      `File bản cũ: ${counts.UNVERIFIED} dòng không kiểm được đã bị sửa sau backfill hay chưa. ` +
        'Thêm --allow-unverified nếu chấp nhận ghi đè.',
    );
  }
  return errors;
}
