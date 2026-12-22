import { readdirSync, readFileSync } from 'fs';
import { join, relative, sep } from 'path';

/**
 * Quy tắc đặt tên của V2: không dùng tiền tố `erp` cho file, ký hiệu export, bảng (KINDU-5269).
 *
 * Ngoại lệ đã chốt: enum quyền `ErpAction`, `ErpResource` (file `erp-action.enum.ts`,
 * `erp-resource.enum.ts`); hậu tố module `-erp` / `_erp`; giá trị header `x-erp-branch-id`;
 * bảng V1 mà V2 còn đọc (`erp_invoices`, `erp_bank_transactions`...) giữ tên cho tới khi tắt V1.
 */
const V2 = __dirname;

const ALLOWED_FILES = new Set(['erp-action.enum.ts', 'erp-resource.enum.ts']);
const ALLOWED_SYMBOLS = new Set(['ErpAction', 'ErpResource']);

/** 8 bảng V2 đã đổi tên ở migration `20261222100000-drop-erp-prefix-v2-tables`. */
export const RENAMED_TABLES = [
  'erp_business_partners',
  'erp_approval_events',
  'erp_approval_settings',
  'erp_proc_orders',
  'erp_proc_order_lines',
  'erp_proc_order_acceptances',
  'erp_proc_requests',
  'erp_proc_request_lines',
] as const;

const FILE_RE = /^erp[-_]/i;
const EXPORT_RE =
  /\bexport\s+(?:declare\s+)?(?:default\s+)?(?:abstract\s+)?(?:class|enum|interface|type|function|const|let|var)\s+((?:Erp[A-Z]|ERP_)\w*)/g;
const ENTITY_RE = /@Entity\(\s*(?:\{\s*name:\s*)?['"`](erp_\w+)['"`]/g;
const OLD_TABLE_RE = new RegExp(`\\b(${RENAMED_TABLES.join('|')})\\b`, 'g');

const toPosix = (p: string) => p.split(sep).join('/');

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return walk(full);
    return /\.(ts|json)$/.test(e.name) ? [full] : [];
  });
}

/** Tên file bắt đầu `erp-` / `erp_` ngoài danh sách miễn. */
export function badFileName(name: string): boolean {
  return FILE_RE.test(name) && !ALLOWED_FILES.has(name);
}

/** Ký hiệu export bắt đầu `Erp` / `ERP_` ngoài danh sách miễn. */
export function badExports(source: string): string[] {
  return [...source.matchAll(EXPORT_RE)]
    .map((m) => m[1])
    .filter((s) => !ALLOWED_SYMBOLS.has(s));
}

/** Tên bảng `erp_*` khai trong `@Entity`. */
export function badEntityTables(source: string): string[] {
  return [...source.matchAll(ENTITY_RE)].map((m) => m[1]);
}

/** Tên bảng cũ (đã đổi) còn xuất hiện trong mã. */
export function oldTableRefs(source: string): string[] {
  return [...source.matchAll(OLD_TABLE_RE)].map((m) => m[1]);
}

const SELF = toPosix(relative(V2, __filename));

function scan(check: (file: string, source: string) => string[]): string[] {
  return walk(V2)
    .map((f) => [toPosix(relative(V2, f)), f] as const)
    .filter(([rel]) => rel !== SELF)
    .flatMap(([rel, f]) =>
      check(f, readFileSync(f, 'utf8')).map((hit) => `${rel}: ${hit}`),
    );
}

describe('V2 naming: bỏ tiền tố erp', () => {
  describe('bộ nhận diện', () => {
    it('tên file', () => {
      expect(badFileName('erp-branch.controller.ts')).toBe(true);
      expect(badFileName('erp_business_partner.entity.ts')).toBe(true);
      expect(badFileName('erp-action.enum.ts')).toBe(false);
      expect(badFileName('procurement-orders-erp.module.ts')).toBe(false);
    });

    it('ký hiệu export', () => {
      const src = [
        'export class ErpFoo {}',
        'export const ERP_BAR = 1;',
        'export enum ErpAction {}',
        'const ERP_LOCAL = 1;',
        'export class ProcurementOrdersErpModule {}',
      ].join('\n');
      expect(badExports(src)).toEqual(['ErpFoo', 'ERP_BAR']);
    });

    it('@Entity và bảng cũ', () => {
      expect(badEntityTables("@Entity('erp_x')")).toEqual(['erp_x']);
      expect(badEntityTables("@Entity({ name: 'erp_y' })")).toEqual(['erp_y']);
      expect(badEntityTables("@Entity({ name: 'proc_orders_erp' })")).toEqual(
        [],
      );
      expect(
        oldTableRefs('FROM erp_proc_orders o JOIN erp_invoices i'),
      ).toEqual(['erp_proc_orders']);
      expect(oldTableRefs('FROM business_partners_management')).toEqual([]);
    });
  });

  describe('src/v2 hiện tại', () => {
    it('không có file erp-* / erp_*', () => {
      expect(
        scan((f) => {
          const name = f.split(sep).pop() ?? '';
          return badFileName(name) ? ['tên file'] : [];
        }),
      ).toEqual([]);
    });

    it('không export ký hiệu Erp* / ERP_*', () => {
      expect(scan((_f, s) => badExports(s))).toEqual([]);
    });

    it('không khai @Entity bảng erp_*', () => {
      expect(scan((_f, s) => badEntityTables(s))).toEqual([]);
    });

    it('không còn tên 8 bảng đã đổi', () => {
      expect(scan((_f, s) => oldTableRefs(s))).toEqual([]);
    });
  });
});
