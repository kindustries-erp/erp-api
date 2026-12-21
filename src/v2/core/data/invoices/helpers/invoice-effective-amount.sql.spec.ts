import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';

import {
  ACTIVE_ADJUSTMENT_LINKS_SQL,
  INVOICE_DEBT_AGG_SQL,
  invoiceAmountSql,
  invoiceDebtLateralSql,
  relatedOriginalExistsSql,
} from './invoice-effective-amount.sql';

const V2 = join(__dirname, '../../../..');

/** Nơi duy nhất được nhắc tên bảng ghép: helper này và các file ghi/đọc lần ghép. */
const OWNERS = [
  'core/data/invoices/helpers/invoice-effective-amount.sql.ts',
  'modules/invoices-finance/helpers/invoice-adjustment-match.sql.ts',
];

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /(?<!\.spec)\.ts$/.test(entry.name) ? [path] : [];
  });

describe('invoice-effective-amount.sql', () => {
  const amount = invoiceAmountSql({
    total: 'i.total_amount',
    status: 'i.tax_invoice_status',
    debt: 'd',
  });

  it('chỉ lấy lần ghép còn hiệu lực giữa hai hóa đơn còn tính', () => {
    expect(ACTIVE_ADJUSTMENT_LINKS_SQL).toContain('l.is_deleted = false');
    for (const alias of ['j', 'o']) {
      expect(ACTIVE_ADJUSTMENT_LINKS_SQL).toContain(
        `${alias}.is_deleted = false`,
      );
      expect(ACTIVE_ADJUSTMENT_LINKS_SQL).toContain(
        `COALESCE(${alias}.tax_invoice_status, 0) NOT IN (4, 6)`,
      );
    }
  });

  it('cấn trừ đã đảo không được tính ở cả hai dạng', () => {
    for (const sql of [INVOICE_DEBT_AGG_SQL, invoiceDebtLateralSql('i.id')]) {
      expect(sql).toContain('c.reversed_at IS NULL');
      expect(sql).toContain('c.reversal_of_id IS NULL');
    }
  });

  it('hóa đơn đã ghép hoặc hết hiệu lực có giá trị 0', () => {
    expect(amount.effective).toMatch(
      /linked_count, 0\) > 0 OR NOT \(COALESCE\(i\.tax_invoice_status, 0\) NOT IN \(4, 6\)\) THEN 0/,
    );
  });

  it('tìm hóa đơn gốc theo số bỏ số 0 đầu và ký hiệu bỏ số mẫu', () => {
    const sql = relatedOriginalExistsSql('i');
    expect(sql).toContain('ro.invoice_no_normalized = regexp_replace');
    expect(sql).toContain("'^[0-9]([CK][0-9]{2})'");
  });

  it('không nơi nào khác trong V2 đọc thẳng bảng ghép', () => {
    const offenders = sources(V2)
      .filter((file) =>
        readFileSync(file, 'utf8').includes('finance_invoice_adjustments'),
      )
      .map((file) => relative(V2, file))
      .filter((file) => !OWNERS.includes(file));
    expect(offenders).toEqual([]);
  });
});
