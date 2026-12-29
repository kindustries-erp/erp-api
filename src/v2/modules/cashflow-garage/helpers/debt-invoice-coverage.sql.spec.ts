import {
  createSqlCapture,
  SqlCapture,
} from '@/common/testing/sql-capture.testing';
import { debtExportColumns } from '../export/debt-export.columns';
import { buildDebtGroupQuery } from './debt-group-ledger.helper';

const scope = { from: '2026-07-01' };
const filter = { direction: 'RECEIVABLE', groupBy: 'vehicle' } as const;

describe('invoiceCoverageColumns', () => {
  let cap: SqlCapture;
  beforeEach(async () => {
    cap = await createSqlCapture();
  });
  const sqlOf = (withInvoices?: boolean) =>
    buildDebtGroupQuery(cap.dataSource, scope, {
      ...filter,
      withInvoices,
    }).getQuery();

  it('không được xem hóa đơn: cột NULL, không đọc bảng hóa đơn', () => {
    const sql = sqlOf();
    expect(sql).toContain('NULL::numeric AS "invoice_missing"');
    expect(sql).toContain('NULL::text AS "invoice_status"');
    expect(sql).not.toContain('finance_netoff_allocations');
    expect(sql).not.toContain('case_invoice_links_garage');
  });

  it('gộp cấn trừ một dòng mỗi khoản và liên kết một dòng mỗi phiếu trước khi nối', () => {
    const sql = sqlOf(true);
    expect(sql).toContain('GROUP BY a.target_id');
    expect(sql).toContain('GROUP BY l.case_id');
    expect(sql).toMatch(/LEFT JOIN \(SELECT a\.target_id/);
    expect(sql).toMatch(/LEFT JOIN \(SELECT l\.case_id/);
  });

  it('xét tình trạng đúng thứ tự', () => {
    const sql = sqlOf(true);
    const at = [
      "'REVIEW'",
      "'NOT_REQUIRED'",
      "'FULL'",
      "'PARTIAL'",
      "'LINKED'",
      "'NONE'",
    ].map((s) => sql.indexOf(s));
    expect(at.every((i) => i > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
});

describe('cột hóa đơn trong Excel', () => {
  const headers = (withInvoices?: boolean) =>
    debtExportColumns('PAYABLE', 'party', withInvoices).map((c) => c.header);

  it('chỉ có khi được xem hóa đơn, tình trạng ghi bằng chữ', () => {
    expect(headers().filter((h) => h.includes('hóa đơn'))).toEqual([]);
    expect(headers(true)).toEqual(
      expect.arrayContaining([
        'Cần hóa đơn',
        'Đã có hóa đơn',
        'Còn thiếu hóa đơn',
        'Tình trạng hóa đơn',
      ]),
    );
    const status = debtExportColumns('PAYABLE', 'party', true).find(
      (c) => c.header === 'Tình trạng hóa đơn',
    )!;
    expect(status.value({ invoiceStatus: 'LINKED' } as never, 0)).toBe(
      'Đã gắn, chưa cấn',
    );
  });
});
