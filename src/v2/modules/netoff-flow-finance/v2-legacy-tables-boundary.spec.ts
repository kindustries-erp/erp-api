import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';

const V2 = join(__dirname, '../..');

/** Tên bảng/cột V1 mà code V2 không được đọc hay ghi.  Áp dụng cả script một lần. */
const FORBIDDEN = [
  'erp_invoice_voucher_netoff',
  'erp_bank_transactions',
  'erp_bank_transaction_id',
  'erp_cash_voucher_id',
  'erp_invoices',
  'erp_invoice_items',
  'erp_invoice_adjustment_netoff',
  'erp_invoice_attachments',
  'erp_bank_accounts',
  'erp_cash_books',
  'erp_bank_account_balances',
  'erp_cash_book_balances',
  'erp_bank_statement_files',
];

/** Module V1 mà code V2 không được import. */
const FORBIDDEN_IMPORTS = ['@/erp-invoices-core', '@/bank-transactions-core'];

/**
 * Ngoại lệ có chủ đích: garage còn đọc bảng V1, sẽ tách ở đợt riêng.
 * (Helper QR garage `kgara-api-core` và entity `ErpChartOfAccount` cũng còn dùng V1.)
 */
const ALLOWED_DIRS = ['modules/cases-garage/legacy-source/'];
const isAllowed = (file: string): boolean =>
  ALLOWED_DIRS.some((d) => relative(V2, file).startsWith(d));

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.ts$/.test(entry.name) && !/\.spec\.ts$/.test(entry.name)
      ? [path]
      : [];
  });

describe('ranh giới V2 ↔ bảng V1', () => {
  it('code V2 không tham chiếu bảng hay cột cấn trừ, sao kê của V1', () => {
    const offenders = sources(V2)
      .filter((f) => !isAllowed(f))
      .flatMap((file) => {
        const text = readFileSync(file, 'utf8');
        return FORBIDDEN.filter((name) => text.includes(name)).map(
          (name) => `${relative(V2, file)}: ${name}`,
        );
      });
    expect(offenders).toEqual([]);
  });

  it('code V2 không import module hóa đơn/sao kê của V1', () => {
    const offenders = sources(V2)
      .filter((f) => !isAllowed(f))
      .flatMap((file) => {
        const text = readFileSync(file, 'utf8');
        return text
          .split('\n')
          .filter((l) => /\bfrom\s+'|require\(|import\(/.test(l))
          .flatMap((l) =>
            FORBIDDEN_IMPORTS.filter((m) => l.includes(m)).map(
              (m) => `${relative(V2, file)}: ${m}`,
            ),
          );
      });
    expect(offenders).toEqual([]);
  });
});
