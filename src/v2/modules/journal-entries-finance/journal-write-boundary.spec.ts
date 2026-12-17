import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative, sep } from 'path';

/**
 * Hai ranh giới của luồng hạch toán V2:
 * 1. Chỉ module này ghi `journal_entries_finance` (mọi đường tạo, duyệt, hủy đi qua command service).
 * 2. Luồng hạch toán V2 không đọc ghi sổ V1.
 */
const V2_ROOT = join(__dirname, '..', '..');
const OWNER = join('modules', 'journal-entries-finance') + sep;

const SQL_WRITE =
  /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"?journal_entr(ies|y_lines)_finance\b/i;
const ENTITY_USE = /\b(JournalEntryEntity|JournalEntryLineEntity)\b/;
const V1_LEDGER =
  /\b(erp_journal_entries|erp_journal_lines|erp_journal_entry_lines|AccountingCoreService|ErpJournalEntry)\b/;

const writesJournal = (source: string): boolean =>
  SQL_WRITE.test(source) || ENTITY_USE.test(source);

/** Phần V2 thuộc luồng hạch toán, không được chạm sổ V1. */
const POSTING_PATHS = [
  join('core', 'posting-flow-core'),
  join('modules', 'posting-rules-finance'),
  join('modules', 'journal-entries-finance'),
  join('modules', 'posting-flow-finance'),
  join('modules', 'invoices-finance'),
  join(
    'modules',
    'cashflow-vouchers-management',
    'services',
    'cashflow-posting.service.ts',
  ),
];

function sourceFiles(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path).flatMap((name) => {
    const child = join(path, name);
    if (statSync(child).isDirectory()) return sourceFiles(child);
    return name.endsWith('.ts') && !name.endsWith('.spec.ts') ? [child] : [];
  });
}

const offenders = (paths: string[], test: (source: string) => boolean) =>
  paths
    .flatMap((p) => sourceFiles(join(V2_ROOT, p)))
    .filter((path) => test(readFileSync(path, 'utf8')))
    .map((path) => relative(V2_ROOT, path));

describe('ranh giới ghi nhật ký chung V2', () => {
  it('nhận ra câu ghi SQL, việc dùng entity và sổ V1', () => {
    expect(writesJournal('INSERT INTO journal_entries_finance (id)')).toBe(
      true,
    );
    expect(writesJournal('delete from\n journal_entry_lines_finance')).toBe(
      true,
    );
    expect(writesJournal('SELECT * FROM journal_entries_finance j')).toBe(
      false,
    );
    expect(V1_LEDGER.test('JOIN erp_journal_entries e')).toBe(true);
  });

  it('chỉ journal-entries-finance được ghi bảng sổ', () => {
    expect(
      offenders(['.'], writesJournal).filter((p) => !p.startsWith(OWNER)),
    ).toEqual([]);
  });

  it('luồng hạch toán V2 không dùng sổ V1', () => {
    expect(offenders(POSTING_PATHS, (s) => V1_LEDGER.test(s))).toEqual([]);
  });
});
