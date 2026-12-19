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

/** Script migrate garage V1 → V2 một lần (KINDU-4961) đọc cột liên kết sao kê của phiếu V1. */
const EXCEPTIONS = [
  'modules/cashflow-garage/migration/v1-migration.source.ts: erp_bank_transaction_id',
  // Đồng bộ GDT trên V2 mirror hóa đơn về bảng V1 (cùng id) cho các chỗ V1 còn đọc (invoice-gdt-sync-v2).
  'modules/invoices-finance/legacy-mirror/legacy-invoice-mirror.ts: erp_invoices',
  'modules/invoices-finance/legacy-mirror/legacy-invoice-mirror.ts: erp_invoice_items',
];

/** Module V1 mà code V2 không được import. */
const FORBIDDEN_IMPORTS = [
  '@/erp-invoices-core',
  '@/bank-transactions-core',
  // Service sơ đồ chứng từ dùng chung đọc bảng V1; V2 dùng `core/engines/document-graph`.
  'document-traceability.service',
];

const IMPORT_EXCEPTIONS = [
  // Sơ đồ chứng từ của hóa đơn V2 chưa chuyển sang `document-graph`.
  'modules/invoices-finance/services/invoice-documents-query.service.ts: document-traceability.service',
];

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
    const offenders = sources(V2).flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      return FORBIDDEN.filter((name) => text.includes(name))
        .map((name) => `${relative(V2, file)}: ${name}`)
        .filter((hit) => !EXCEPTIONS.includes(hit));
    });
    expect(offenders).toEqual([]);
  });

  it('code V2 không import module hóa đơn/sao kê và service sơ đồ của V1', () => {
    const offenders = sources(V2).flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      return text
        .split('\n')
        .filter((l) => /\bfrom\s+'|require\(|import\(/.test(l))
        .flatMap((l) =>
          FORBIDDEN_IMPORTS.filter((m) => l.includes(m)).map(
            (m) => `${relative(V2, file)}: ${m}`,
          ),
        )
        .filter((hit) => !IMPORT_EXCEPTIONS.includes(hit));
    });
    expect(offenders).toEqual([]);
  });
});
