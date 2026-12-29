import * as fs from 'fs';
import * as path from 'path';

const V2 = path.resolve(__dirname, '../../..');
const GARAGE_MODULES = [
  'modules/cases-garage/',
  'modules/cashflow-garage/',
  'modules/operating-expenses-garage/',
];

/** Biên duy nhất với V1: sync KGara (bảng nguồn, service sync, cổng nhận vụ việc). */
const ALLOWED_V1_IMPORTS = [
  'entities/kgara_branch.entity',
  'entities/kgara_case.entity',
  'entities/kgara_case_service.entity',
  'entities/kgara_gross_profit.entity',
  'enums/kgara-account.enum',
  'helpers/kgara-availability.helper',
  'hub/case-projector.port',
  'kgara-sync.service',
  'services/kgara-bulk-sync.service',
];

/** Bảng thu chi, công nợ, chi phí, liên kết hóa đơn của V1: V2 có bảng riêng. */
const V1_OWN_TABLES = [
  'kgara_case_settlements',
  'kgara_cashflow_vouchers',
  'kgara_operating_expenses',
  'kgara_case_linked_invoice',
];

/**
 * Script một lần còn đọc bảng tiền V1: nạp bù `cases_garage` (so settlement) và migrate garage V1 → V2
 * (KINDU-4961: nguồn phiếu, settlement, chi phí; bước wipe giữ file của phiếu có id V1),
 * và chuyển liên kết hóa đơn của phiếu (KINDU-5314).
 * Riêng thanh toán theo khoản đọc lúc chạy: chặn dòng sao kê đã có phiếu ở V1 để không ghi thu hai lần
 * (KINDU-6622). Chỉ đọc; bỏ khi V1 tắt hẳn.
 */
const TABLE_EXCEPTIONS = [
  'modules/case-settlement-process-garage/helpers/legacy-statement-voucher.sql.ts: kgara_cashflow_vouchers',
  'modules/cases-garage/legacy-source/legacy-case-backfill.source.ts: kgara_case_settlements',
  'modules/cases-garage/legacy-source/legacy-case-invoice-link.source.ts: kgara_case_linked_invoice',
  'modules/cashflow-garage/migration/v1-migration.source.ts: kgara_case_settlements',
  'modules/cashflow-garage/migration/v1-migration.source.ts: kgara_cashflow_vouchers',
  'modules/cashflow-garage/migration/v1-migration.source.ts: kgara_operating_expenses',
  'modules/cashflow-garage/migration/v1-migration.wipe.ts: kgara_cashflow_vouchers',
];

/**
 * TẠM bỏ qua (2026-12-26): "Vì sao còn nợ" (KINDU-6191) còn đọc bảng V1.
 * Gỡ khi module chuyển hết sang nguồn V2.
 */
const SKIPPED_MODULE = 'modules/debt-diagnosis-garage/';

const V1_IMPORT =
  /(?:from\s+|import\(\s*|require\(\s*)['"][^'"]*kgara-api-core\/?([^'"]*)['"]/g;

const v1Imports = (source: string): string[] =>
  [...source.matchAll(V1_IMPORT)].map((m) => m[1]);

const v1Tables = (source: string): string[] =>
  V1_OWN_TABLES.filter((table) =>
    new RegExp(
      `(?:\\b(?:FROM|JOIN|UPDATE|INTO)\\s+|(?:from|[Jj]oin)\\(\\s*['"\`])"?${table}\\b`,
    ).test(source),
  );

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /(?<!\.spec|\.testing)\.ts$/.test(entry.name) ? [full] : [];
  });
}

const files = sourceFiles(V2).map((file) => ({
  name: path.relative(V2, file).split(path.sep).join('/'),
  source: fs.readFileSync(file, 'utf8'),
}));

describe('V2 ↔ kgara-api-core: chỉ biên sync KGara', () => {
  it('V2 chỉ import các mục thuộc biên sync', () => {
    const offenders = files.flatMap(({ name, source }) =>
      v1Imports(source)
        .filter((item) => !ALLOWED_V1_IMPORTS.includes(item))
        .map((item) => `${name}: ${item}`),
    );
    expect(offenders).toEqual([]);
  });

  it('chỉ ba module garage được dùng biên sync', () => {
    const outside = files
      .filter(({ source }) => v1Imports(source).length > 0)
      .map(({ name }) => name)
      .filter((name) => !GARAGE_MODULES.some((m) => name.startsWith(m)));
    expect(outside).toEqual([]);
  });

  it('danh sách cho phép không giữ mục đã hết dùng', () => {
    const used = new Set(files.flatMap(({ source }) => v1Imports(source)));
    expect(ALLOWED_V1_IMPORTS.filter((item) => !used.has(item))).toEqual([]);
  });

  it('V2 không đọc hay ghi bảng nghiệp vụ của V1', () => {
    const found = files
      .filter(({ name }) => !name.startsWith(SKIPPED_MODULE))
      .flatMap(({ name, source }) =>
        v1Tables(source).map((table) => `${name}: ${table}`),
      );
    expect(found).toEqual(TABLE_EXCEPTIONS);
  });

  it('bộ dò bắt được import và truy vấn', () => {
    expect(
      v1Imports("import { A } from '@/kgara-api-core/helpers/a';"),
    ).toEqual(['helpers/a']);
    expect(v1Imports("require('../../kgara-api-core/b')")).toEqual(['b']);
    expect(v1Tables('SELECT 1 FROM kgara_cashflow_vouchers v')).toEqual([
      'kgara_cashflow_vouchers',
    ]);
    expect(
      v1Tables(".leftJoin('kgara_case_settlements', 's', 'true')"),
    ).toEqual(['kgara_case_settlements']);
    expect(v1Tables('/** Trước đây đọc `kgara_case_settlements`. */')).toEqual(
      [],
    );
  });
});
