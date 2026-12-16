import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..');

/** Nạp dữ liệu từ V1 và đăng ký DI: được phép chạm V1 cho tới khi V2 có nguồn riêng. */
const LOADERS = [
  'cases-garage.module.ts',
  'services/case-projector.service.ts',
  'helpers/kgara-case.mapper.ts',
  // Xuất Excel kỳ: dùng lại helper dựng sheet/style của kgara-api-core, chưa có bản V2.
  'export/period-report-workbook.builder.ts',
  'export/period-report-workbook.columns.ts',
];

const TOUCHES_LEGACY = [
  /(?:from\s+|import\(\s*|require\(\s*)['"][^'"]*kgara-api-core[^'"]*['"]/,
  /\b(?:FROM|JOIN|UPDATE|INTO)\s+"?kgara_[a-z_]+/,
];

const touchesLegacy = (source: string) =>
  TOUCHES_LEGACY.some((pattern) => pattern.test(source));

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /(?<!\.spec)\.ts$/.test(entry.name) ? [full] : [];
  });
}

describe('cases-garage: ranh giới đọc dữ liệu V1', () => {
  const touching = sourceFiles(ROOT)
    .filter((file) => touchesLegacy(fs.readFileSync(file, 'utf8')))
    .map((file) => path.relative(ROOT, file).split(path.sep).join('/'))
    .filter((file) => !file.startsWith('legacy-source/'));

  it('chỉ legacy-source/ và danh sách cho phép được chạm kgara', () => {
    const allowed = new Set(LOADERS);
    expect(touching.filter((file) => !allowed.has(file))).toEqual([]);
  });

  it('danh sách cho phép không giữ file đã hết chạm kgara', () => {
    const stale = LOADERS.filter((f) => !touching.includes(f));
    expect(stale).toEqual([]);
  });

  it('bộ dò bắt được import và SQL thô', () => {
    expect(touchesLegacy("import { A } from '@/kgara-api-core/a';")).toBe(true);
    expect(touchesLegacy('SELECT 1 FROM kgara_cases k')).toBe(true);
    expect(touchesLegacy('/** Chiếu từ `kgara_cases`. */')).toBe(false);
  });
});
