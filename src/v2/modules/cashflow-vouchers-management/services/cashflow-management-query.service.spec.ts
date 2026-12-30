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
    // `trans_date` là cột date (ngày giờ VN): so sánh bao gồm hai đầu, nên date_to ngày trần gồm cả ngày cuối
    // (list và xuất Excel dùng chung bộ lọc này).
    expect(sql).toMatch(/"v"\."trans_date" >= \$\d/);
    expect(sql).toMatch(/"v"\."trans_date" <= \$\d/);
  });

  it('partnerKey lọc theo khóa đối tượng, bỏ chuyển nội bộ và tài khoản đã xóa', async () => {
    await service.findPage({ partnerKey: "name_o'brien" });
    const { sql, params } = cap.calls[0];
    expect(params).toContain("name_o'brien");
    expect(sql).not.toContain("name_o'brien");
    expect(sql).toContain("IS DISTINCT FROM 'INTERNAL_TRANSFER'");
    expect(sql).toContain('finance_bank_accounts pba');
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

  it('lọc linkStatus và invoiceNo gồm cả link v2 và cấn trừ V1, giá trị đi bằng tham số', async () => {
    await service.findPage({
      column_filters: JSON.stringify({ linkStatus: ['UNLINKED'] }),
      column_operators: JSON.stringify({
        invoiceNo: { operator: 'contains', value: '2156' },
      }),
    });
    const { sql, params } = cap.calls[0];
    expect(whereOf(sql)).toContain('cashflow_invoice_links');
    expect(whereOf(sql)).toContain('finance_netoff_allocations');
    expect(whereOf(sql)).toContain('"v"."id"');
    expect(sql).not.toContain('2156');
    expect(params).toEqual(expect.arrayContaining(['%2156%']));
  });

  it('lọc cột Đối tác theo tên đang hiện (danh mục, rồi tên sao kê), giá trị đi bằng tham số', async () => {
    await service.findPage({
      column_operators: JSON.stringify({
        partnerName: { operator: 'contains', value: 'Bosch' },
      }),
      sort: 'partnerName',
    });
    const { sql, params } = cap.calls[0];
    expect(whereOf(sql)).toContain('business_partners_management');
    expect(sql.slice(sql.indexOf(' ORDER BY '))).toContain(
      'business_partners_management',
    );
    expect(sql).not.toContain('Bosch');
    expect(params.join(' ').toLowerCase()).toContain('bosch');
  });

  it('tìm số tiền và số hóa đơn cùng cột chữ, giá trị đi bằng tham số; tìm chữ không thêm điều kiện số', async () => {
    await service.findPage({ search: '1.500.000' });
    const { sql, params } = cap.calls[0];
    expect(whereOf(sql)).toContain('trunc("v"."amount")');
    expect(whereOf(sql)).toContain('finance_invoices');
    expect(whereOf(sql)).not.toContain('1500000');
    expect(params).toEqual(expect.arrayContaining(['%1500000%']));

    cap.calls.length = 0;
    await service.findPage({ search: 'công ty' });
    expect(whereOf(cap.calls[0].sql)).not.toContain('trunc(');
  });

  it('withInvoices nạp một lần cho cả trang, dòng không có hóa đơn trả mảng rỗng', async () => {
    const query = jest
      .spyOn(cap.dataSource.manager, 'query')
      .mockResolvedValue([
        { voucherId: '1', invoiceId: 'i1', kind: 'LINK' },
        { voucherId: '1', invoiceId: 'i2', kind: 'NET_OFF' },
      ]);
    const out = await service.withInvoices([
      { id: '1' },
      { id: '2' },
    ] as CashflowManagementRow[]);
    expect(query).toHaveBeenCalledTimes(1);
    expect(out[0].invoices?.map((i) => i.kind)).toEqual(['LINK', 'NET_OFF']);
    expect(out[1].invoices).toEqual([]);
  });

  it('column-options cột ngoài whitelist trả trang rỗng, không chạy SQL', async () => {
    const page = await service.findColumnOptions('password', {});
    expect(page.items).toEqual([]);
    expect(cap.calls).toHaveLength(0);
  });

  it('withAccountNames nạp tên tài khoản NH, mã NH, số TK / sổ quỹ một lần cho cả trang', async () => {
    const query = jest
      .spyOn(cap.dataSource.manager, 'query')
      .mockResolvedValue([
        {
          id: 'acc-1',
          name: 'TCB 1903',
          bankCode: 'TCB',
          accountNumber: '1903',
        },
        {
          id: 'cb-1',
          name: 'Quỹ NSG',
          bankCode: null,
          accountNumber: null,
        },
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
    expect(out.map((r) => r.bankCode)).toEqual(['TCB', null, null]);
    expect(out.map((r) => r.accountNumber)).toEqual(['1903', null, null]);
  });

  it('gắn tên đối tác trong danh mục bằng một truy vấn, dòng không có partnerId giữ nguyên', async () => {
    const query = jest
      .spyOn(cap.dataSource.manager, 'query')
      .mockResolvedValue([{ id: 'p1', name: 'NCC A' }]);

    const out = await service.withPartnerNames([
      { partnerId: 'p1' },
      { partnerId: null },
    ] as never);

    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][1]).toEqual([['p1']]);
    expect(out.map((r) => r.partnerMasterName)).toEqual(['NCC A', null]);
  });
});
