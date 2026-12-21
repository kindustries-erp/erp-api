import { QueryRunner } from 'typeorm';
import { AddFinanceInvoicePdfDiagnostics20261218170000 } from './20261218170000-add-finance-invoice-pdf-diagnostics';

describe('AddFinanceInvoicePdfDiagnostics20261218170000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn(() => Promise.resolve([]));
    await new AddFinanceInvoicePdfDiagnostics20261218170000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map((c: unknown[]) => c[0] as string);
  };

  it('up() thêm 3 cột, index một phần và backfill phân loại HĐ đang lỗi', async () => {
    const [alter, index, backfill] = await run('up');
    expect(alter).toContain('"pdf_fail_kind" varchar(16)');
    expect(alter).toContain('"pdf_attempts" int NOT NULL DEFAULT 0');
    expect(alter).toContain('"pdf_attempted_at" timestamptz');
    expect(index).toContain('IDX_finance_invoices_pdf_backfill');
    expect(index).toContain(
      'WHERE "pdf_file_key" IS NULL AND "is_deleted" = false',
    );
    expect(backfill).toContain(`WHERE "pdf_source" = 'failed'`);
    // not_found phải xét trước manual
    expect(backfill.indexOf("'not_found'")).toBeLessThan(
      backfill.indexOf("'manual'"),
    );
    expect(backfill).toContain(`ILIKE '%Cloudflare%'`);
    expect(backfill).toContain("ELSE 'retryable'");
  });

  it('down() xóa index rồi xóa cột', async () => {
    const [index, alter] = await run('down');
    expect(index).toContain(
      'DROP INDEX IF EXISTS "IDX_finance_invoices_pdf_backfill"',
    );
    expect(alter).toContain('DROP COLUMN IF EXISTS "pdf_fail_kind"');
  });
});
