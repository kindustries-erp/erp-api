import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative, sep } from 'path';

/**
 * Mọi cấn trừ đi qua orchestration (`netoff-flow-core` / module này). Spec quét `src/v2`
 * để chặn đường ghi thứ hai; thêm loại đích thì viết adapter cho orchestration.
 * `scripts/` là script sửa dữ liệu chạy tay, ngoài phạm vi.
 */
const V2_ROOT = join(__dirname, '..', '..');
const OWNER = join('modules', 'netoff-flow-finance') + sep;

const SQL_WRITE =
  /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"?(finance_netoff_allocations|erp_invoice_voucher_netoff)\b/i;
/** Dùng entity cấn trừ ở module khác là mở đường ghi qua repository. */
const ENTITY_USE = /\b(NetoffAllocation|ErpInvoiceVoucherNetOff)\b/;

const violates = (source: string): boolean =>
  SQL_WRITE.test(source) || ENTITY_USE.test(source);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return name === 'scripts' ? [] : sourceFiles(path);
    }
    return name.endsWith('.ts') && !name.endsWith('.spec.ts') ? [path] : [];
  });
}

describe('ranh giới ghi cấn trừ', () => {
  it('nhận ra câu ghi SQL và việc dùng entity', () => {
    expect(violates('INSERT INTO erp_invoice_voucher_netoff (id)')).toBe(true);
    expect(violates('delete from\n finance_netoff_allocations')).toBe(true);
    expect(violates('repo: Repository<NetoffAllocation>')).toBe(true);
    expect(violates('SELECT * FROM erp_invoice_voucher_netoff')).toBe(false);
  });

  it('chỉ netoff-flow-finance được ghi bảng cấn trừ', () => {
    const offenders = sourceFiles(V2_ROOT)
      .map((path) => relative(V2_ROOT, path))
      .filter((path) => !path.startsWith(OWNER))
      .filter((path) => violates(readFileSync(join(V2_ROOT, path), 'utf8')));
    expect(offenders).toEqual([]);
  });
});
