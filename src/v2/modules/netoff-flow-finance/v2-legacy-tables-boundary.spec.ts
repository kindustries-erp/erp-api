import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';

const V2 = join(__dirname, '../..');

/** Tên bảng/cột V1 mà code V2 không được đọc hay ghi. Script một lần nằm trong `scripts/` thì được phép. */
const FORBIDDEN = [
  'erp_invoice_voucher_netoff',
  'erp_bank_transactions',
  'erp_bank_transaction_id',
  'erp_cash_voucher_id',
];

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === 'scripts' ? [] : sources(path);
    }
    return /\.ts$/.test(entry.name) && !/\.spec\.ts$/.test(entry.name)
      ? [path]
      : [];
  });

describe('ranh giới V2 ↔ bảng V1', () => {
  it('code V2 (ngoài scripts/) không tham chiếu bảng hay cột cấn trừ, sao kê của V1', () => {
    const offenders = sources(V2).flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      return FORBIDDEN.filter((name) => text.includes(name)).map(
        (name) => `${relative(V2, file)}: ${name}`,
      );
    });
    expect(offenders).toEqual([]);
  });
});
