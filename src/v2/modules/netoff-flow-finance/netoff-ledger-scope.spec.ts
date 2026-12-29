import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

/**
 * Sổ `finance_netoff_allocations` chứa hai loại dòng độc lập: `CASHFLOW → INVOICE` (cấn tiền, giảm công nợ
 * hóa đơn) và `INVOICE → GARAGE_DEBT` (cấn hóa đơn vào khoản nợ garage, không giảm gì). Câu đọc nào không nói
 * rõ loại dòng sẽ cộng lẫn hai loại, nên mỗi câu đọc phải có điều kiện `source_type` hoặc `target_type`.
 */
const V2_ROOT = join(__dirname, '..', '..');
const READ = /\b(?:FROM|JOIN)\s+finance_netoff_allocations\b/g;
const SCOPE = /source_type\s*=|target_type\s*=|\$\{(?:ACTIVE\w*|where)\}/;
/** Đọc theo id của dòng đã biết loại: dòng đảo, người đảo, lô sửa dữ liệu chạy tay. */
const BY_ID = /reversal_of_id\s*=|WHERE\s+id\s*=\s*ANY/;

/** Đoạn từ chỗ đọc tới hết câu SQL (dấu backtick đóng). */
function unscopedReads(source: string): string[] {
  return [...source.matchAll(READ)]
    .map((m) => source.slice(m.index, source.indexOf('`', m.index)))
    .filter((sql) => !SCOPE.test(sql) && !BY_ID.test(sql));
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return name.endsWith('.ts') && !name.endsWith('.spec.ts') ? [path] : [];
  });
}

describe('phạm vi đọc sổ cấn trừ', () => {
  it('nhận ra câu đọc thiếu loại dòng', () => {
    const open = 'WHERE a.target_id = $1 AND a.reversed_at IS NULL';
    expect(
      unscopedReads(`\`SELECT 1 FROM finance_netoff_allocations a ${open}\``),
    ).toHaveLength(1);
    expect(
      unscopedReads(
        `\`SELECT 1 FROM finance_netoff_allocations a ${open} AND a.source_type = 'CASHFLOW'\``,
      ),
    ).toEqual([]);
  });

  it('mọi câu đọc của V2 nói rõ loại dòng', () => {
    const offenders = sourceFiles(V2_ROOT).flatMap((path) =>
      unscopedReads(readFileSync(path, 'utf8')).map(
        (sql) => `${relative(V2_ROOT, path)}: ${sql.slice(0, 120)}`,
      ),
    );
    expect(offenders).toEqual([]);
  });
});
