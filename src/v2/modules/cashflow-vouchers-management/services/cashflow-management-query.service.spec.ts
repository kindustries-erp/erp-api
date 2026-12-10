import {
  createSqlCapture,
  type SqlCapture,
} from '@/common/testing/sql-capture.testing';
import type { CashflowManagementRow } from '../dto/cashflow-management-response.dto';
import { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import { CashflowManagementQueryService } from './cashflow-management-query.service';

/** Phần điều kiện của câu SQL (sau WHERE), bỏ danh sách cột SELECT. */
const whereOf = (sql: string) => sql.slice(sql.indexOf(' WHERE '));

describe('CashflowManagementQueryService', () => {
  let cap: SqlCapture;
  let service: CashflowManagementQueryService;

  beforeEach(async () => {
    cap = await createSqlCapture([CashflowVoucherManagement]);
    service = new CashflowManagementQueryService(
      cap.dataSource.getRepository(CashflowVoucherManagement),
    );
  });

  it('bỏ dòng xóa mềm; chi nhánh header khớp branch_id hoặc nằm trong branch_ids', async () => {
    await service.findPage({ branchId: 'b1' });
    expect(cap.calls.length).toBeGreaterThan(0);
    for (const { sql, params } of cap.calls) {
      expect(sql).toContain('"v"."is_deleted" = false');
      expect(sql).toMatch(/"v"\."branch_id" = \$\d/);
      expect(sql).toMatch(/ANY\("v"\."branch_ids"\)/);
      expect(params).toContain('b1');
    }
  });

  it('branchIds giao mảng; __BLANK__ lấy dòng chưa gán chi nhánh', async () => {
    await service.findPage({ branchIds: ['b1', '__BLANK__'] });
    const { sql, params } = cap.calls[0];
    expect(sql).toMatch(/"v"\."branch_ids" && CAST\(/);
    expect(sql).toMatch(/cardinality\("v"\."branch_ids"\) = 0/);
    expect(params).toEqual(expect.arrayContaining([['b1']]));
  });

  it('không chọn chi nhánh thì không lọc chi nhánh', async () => {
    await service.findPage({});
    for (const { sql } of cap.calls) {
      expect(whereOf(sql)).not.toContain('branch_id');
    }
  });

  it('lọc nguồn, chiều tiền, tài khoản, đối tác, lô import và khoảng ngày bằng tham số', async () => {
    await service.findPage({
      sourceType: 'BANK',
      transactionType: 'IN',
      bankAccountId: 'acc-1',
      partnerId: 'p-1',
      importBatchId: 'batch-1',
      date_from: '2026-11-01',
      date_to: '2026-11-30',
    });
    const { sql, params } = cap.calls[0];
    expect(sql).toContain('"v"."credit_amount" > 0');
    expect(params).toEqual(
      expect.arrayContaining([
        'BANK',
        'acc-1',
        'p-1',
        'batch-1',
        '2026-11-01',
        '2026-11-30',
      ]),
    );
  });

  it('sourceType ngoài BANK/CASH bị bỏ qua, OUT lọc debit', async () => {
    await service.findPage({
      sourceType: "BANK' OR 1=1",
      transactionType: 'OUT',
    });
    const { sql, params } = cap.calls[0];
    expect(params).not.toContain("BANK' OR 1=1");
    expect(whereOf(sql)).not.toContain('source_type');
    expect(sql).toContain('"v"."debit_amount" > 0');
  });

  it('summaries tính credit/debit/amount/signedAmount bỏ dòng hủy', async () => {
    await service.findPage({
      summary_keys: 'creditAmount,debitAmount,signedAmount',
    });
    const sql = cap.calls.map((c) => c.sql).join('\n');
    expect(sql).toMatch(/SUM\(.*credit_amount/s);
    expect(sql).toContain("<> 'CANCELLED'");
  });

  it('column-options cột ngoài whitelist trả trang rỗng, không chạy SQL', async () => {
    const page = await service.findColumnOptions('password', {});
    expect(page.items).toEqual([]);
    expect(cap.calls).toHaveLength(0);
  });

  it('withAccountNames nạp tên tài khoản NH / sổ quỹ một lần cho cả trang', async () => {
    const query = jest
      .spyOn(cap.dataSource.manager, 'query')
      .mockResolvedValue([
        { id: 'acc-1', name: 'TCB 1903' },
        { id: 'cb-1', name: 'Quỹ NSG' },
      ]);
    const rows = [
      { id: '1', bankAccountId: 'acc-1', cashBookId: null },
      { id: '2', bankAccountId: null, cashBookId: 'cb-1' },
      { id: '3', bankAccountId: null, cashBookId: null },
    ] as CashflowManagementRow[];
    const out = await service.withAccountNames(rows);
    expect(query).toHaveBeenCalledTimes(1);
    expect(out.map((r) => r.accountName)).toEqual([
      'TCB 1903',
      'Quỹ NSG',
      null,
    ]);
  });
});
