/**
 * Chặn chỗ đọc chi phí hoặc lãi ghi nhận của KGara mà bỏ qua quy tắc hoa hồng.
 * File đọc các cột này phải import `kgara-commission` hoặc presenter áp quy tắc; nếu không thì nằm trong một trong hai danh sách.
 */
import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..');
const READS_RECORDED_MONEY =
  /\b(gp|c|case|grossProfit)"?\."?(chi_phi|chiPhi|loi_nhuan|loiNhuan)\b|\.(addSelect|select)\('gp\.(chiPhi|loiNhuan)'/;
const USES_RULE =
  /from '[^']*(kgara-commission(\.util|\.sql)|kgara-case-money\.presenter|garage-payable-settlement\.helper)'/;

/** Đọc số gốc có chủ đích: chỉ dùng để tìm kiếm theo số KGara. */
const RECORDED_ON_PURPOSE = [
  'services/kgara-completed-cases-export.service.ts',
];

/** Chưa áp quy tắc. Mọi chỗ đã xử lý xong: giữ danh sách rỗng. */
const PENDING: string[] = [];

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.ts$/.test(entry.name) && !/\.spec\.ts$/.test(entry.name)
      ? [full]
      : [];
  });
}

describe('đọc chi phí, lãi KGara phải qua quy tắc hoa hồng', () => {
  const unguarded = sourceFiles(ROOT)
    .filter((file) => !path.basename(file).startsWith('kgara-commission'))
    .filter((file) => {
      const source = fs.readFileSync(file, 'utf8');
      return READS_RECORDED_MONEY.test(source) && !USES_RULE.test(source);
    })
    .map((file) => path.relative(ROOT, file).split(path.sep).join('/'));

  it('không có chỗ đọc mới bỏ qua quy tắc', () => {
    const allowed = new Set([...RECORDED_ON_PURPOSE, ...PENDING]);

    expect(unguarded.filter((file) => !allowed.has(file))).toEqual([]);
  });

  it('danh sách chờ không còn file đã sửa', () => {
    expect(PENDING.filter((file) => !unguarded.includes(file))).toEqual([]);
  });

  it('mẫu quét nhận ra cách đọc trong SQL và QueryBuilder', () => {
    expect(
      [
        'COALESCE(gp.chi_phi, 0)',
        'COALESCE("gp"."chi_phi", "c"."chi_phi", 0)',
        'COALESCE("case"."loi_nhuan", 0)',
        'const v = c.chiPhi;',
        ".addSelect('gp.chiPhi', 'chiPhi')",
      ].filter((sample) => !READS_RECORDED_MONEY.test(sample)),
    ).toEqual([]);
  });
});
