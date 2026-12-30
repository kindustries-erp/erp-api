import { NotFoundException } from '@nestjs/common';
import {
  createSqlCapture,
  type SqlCapture,
} from '@/common/testing/sql-capture.testing';
import { AbstractCashflowVoucherQueryService } from '@/v2/core/data/cashflow-vouchers';
import type { CashflowVoucherGarageRow } from '../dto/cashflow-voucher-garage.types';
import { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import { CashflowVoucherGarageQueryService } from './cashflow-voucher-garage-query.service';

describe('CashflowVoucherGarageQueryService', () => {
  let cap: SqlCapture;
  let service: CashflowVoucherGarageQueryService;

  beforeEach(async () => {
    cap = await createSqlCapture([CashflowVoucherGarage]);
    service = new CashflowVoucherGarageQueryService(
      cap.dataSource.getRepository(CashflowVoucherGarage),
    );
  });

  it('có chọn chi nhánh ERP thì lọc branch_id, bỏ phiếu đã xóa mềm', async () => {
    await service.findPage({ branchId: 'b1' });
    expect(cap.calls.length).toBeGreaterThan(0);
    for (const { sql, params } of cap.calls) {
      expect(sql).toContain('"v"."is_deleted" = false');
      expect(sql).toMatch(/"?v"?\."?branch_id"? = \$1/);
      expect(params).toContain('b1');
    }
  });

  it('không chọn chi nhánh thì không lọc chi nhánh', async () => {
    await service.findPage({});
    for (const { sql } of cap.calls) {
      expect(sql).not.toMatch(/branch_id"? =/);
      expect(sql).not.toMatch(/branch_external_id"? =/);
    }
  });

  it('lọc loại phiếu, vụ việc, khoảng ngày; status ngoài whitelist bị bỏ qua', async () => {
    await service.findPage({
      branchId: 'b1',
      voucherType: 'RECEIPT',
      caseId: 'c1',
      status: 'PAID',
      date_from: '2026-11-01',
      date_to: '2026-11-30',
    });
    expect(cap.calls[0].params).toEqual(
      expect.arrayContaining([
        'b1',
        'RECEIPT',
        'c1',
        'PAID',
        '2026-11-01',
        '2026-11-30',
      ]),
    );
    cap.calls.length = 0;
    await service.findPage({ branchId: 'b1', status: "PAID' OR 1=1" });
    expect(cap.calls[0].params).not.toContain("PAID' OR 1=1");
  });

  it('overdueBucket lọc phiếu dự thu, dự chi theo cột status của v2', async () => {
    await service.findPage({ overdueBucket: 'D31_90' });
    for (const { sql } of cap.calls) {
      expect(sql).toMatch(/"?v"?\."?status"? = 'EXPECTED'/);
      expect(sql).toMatch(/"?v"?\."?trans_date"? >= \$/);
      expect(sql).toMatch(/"?v"?\."?trans_date"? <= \$/);
    }
  });

  it('sắp xếp mặc định: phiếu hủy sau cùng, ngày giảm dần, kèm tie-breaker id', async () => {
    await service.findPage({ branchId: 'b1' });
    expect(cap.calls[0].sql).toContain(
      `ORDER BY (CASE WHEN "v"."status" = 'CANCELLED' THEN 1 ELSE 0 END) ASC, "v"."trans_date" DESC, "v"."id" ASC`,
    );
  });

  it('lọc theo phiếu DV: gồm cả phiếu chia nhiều phiếu DV, trả phần của riêng phiếu DV đó', async () => {
    const repo = cap.dataSource.getRepository(CashflowVoucherGarage);
    const row = { id: 'v1', amount: 900 } as never;
    const whole = { id: 'v2', amount: 100 } as never;
    const page = jest
      .spyOn(AbstractCashflowVoucherQueryService.prototype, 'findPage')
      .mockResolvedValue({ items: [row, whole] } as never);
    const query = jest
      .spyOn(repo.manager, 'query')
      .mockResolvedValue([
        { voucherId: 'v1', amount: 300, otherAmount: 50, otherNote: 'Phí cẩu' },
      ]);
    const { items } = await service.findPage({ caseId: 'c2' });
    page.mockRestore();
    query.mockRestore();
    expect(items.map((i) => i.caseShare)).toEqual([
      { amount: 300, otherAmount: 50, otherNote: 'Phí cẩu' },
      { amount: 100, otherAmount: 0, otherNote: null },
    ]);

    await service.findPage({ caseId: 'c2' });
    expect(cap.calls[0].sql).toContain('cashflow_voucher_case_splits_garage');
  });

  it('findOne: phiếu khác chi nhánh coi như không tồn tại', async () => {
    cap.respond(() => []);
    await expect(service.findOne('b1', 'v1')).rejects.toThrow(
      NotFoundException,
    );
    expect(cap.calls[0].params).toEqual(expect.arrayContaining(['v1', 'b1']));
  });
  it('findByCode: tra id theo số phiếu trong chi nhánh rồi trả như findOne', async () => {
    const repo = cap.dataSource.getRepository(CashflowVoucherGarage);
    const find = jest
      .spyOn(repo, 'findOne')
      .mockResolvedValueOnce({ id: 'v1' } as CashflowVoucherGarage)
      .mockResolvedValueOnce(null);
    const svc = new CashflowVoucherGarageQueryService(repo);
    await expect(svc.findByCode('b1', 'PT-1')).rejects.toThrow(
      NotFoundException,
    );
    expect(find.mock.calls[0][0].where).toMatchObject({
      voucherCode: 'PT-1',
      branchId: 'b1',
      isDeleted: false,
    });
    expect(find.mock.calls[1][0].where).toMatchObject({ id: 'v1' });
    find.mockRestore();
  });

  it('findOne: trả kèm caseSplits (mã phiếu DV, doanh thu, còn nợ) đọc bằng SQL theo phiếu', async () => {
    const repo = cap.dataSource.getRepository(CashflowVoucherGarage);
    jest.spyOn(repo, 'findOne').mockResolvedValue({
      id: 'v1',
      voucherType: 'RECEIPT',
      amount: '500.00',
      caseId: null,
      transDate: '2026-12-05',
      createdAt: new Date('2026-12-05T00:00:00Z'),
    } as CashflowVoucherGarage);
    const query = jest.spyOn(repo.manager, 'query').mockResolvedValue([
      {
        id: 's1',
        case_id: 'c1',
        amount: '200.00',
        case_code: 'PDV1',
        license_plate: '30A-1',
        total_amount_with_tax: '1000.00',
        receivable_balance: '800.00',
        payable_balance: 0,
      },
    ]);
    const svc = new CashflowVoucherGarageQueryService(repo);
    const out = await svc.findOne(undefined, 'v1');
    expect(query.mock.calls[0][0]).toContain(
      'cashflow_voucher_case_splits_garage',
    );
    expect(query.mock.calls[0][1]).toEqual(['v1']);
    expect(out.caseSplits).toEqual([
      {
        id: 's1',
        caseId: 'c1',
        caseCode: 'PDV1',
        licensePlate: '30A-1',
        otherAmount: 0,
        otherNote: null,
        amount: 200,
        revenue: 1000,
        receivableBalance: 800,
        payableBalance: 0,
        debtLines: null,
        hasInvoice: false,
      },
    ]);
    jest.restoreAllMocks();
  });

  describe('cảnh báo theo phiếu', () => {
    const item = (id: string, caseId: string | null) =>
      ({ id, caseId, warnings: [] }) as unknown as CashflowVoucherGarageRow;
    const pageOf = (items: CashflowVoucherGarageRow[]) =>
      jest
        .spyOn(AbstractCashflowVoucherQueryService.prototype, 'findPage')
        .mockResolvedValue({
          items,
          pagination: { page: 1, pageSize: 20, total: items.length },
        } as never);
    afterEach(() => jest.restoreAllMocks());

    it('trang không có phiếu gắn phiếu DV thì không truy vấn thêm', async () => {
      pageOf([item('v1', null)]);
      const res = await service.findPage({});
      expect(cap.calls).toHaveLength(0);
      expect(res.items[0].warnings).toEqual([]);
    });

    it('đọc phiếu DV và mọi phiếu của chúng bằng 2 truy vấn theo mảng id, gắn mã vào dòng', async () => {
      pageOf([item('v1', 'c1'), item('v2', 'c1')]);
      cap.respond((sql) =>
        sql.includes('"cases_garage"')
          ? [
              {
                id: 'c1',
                caseCode: 'PDV-001',
                status: 'CANCELLED',
                totalWithTax: '1000',
              },
            ]
          : [
              {
                id: 'v1',
                caseId: 'c1',
                voucherType: 'RECEIPT',
                status: 'PAID',
                amount: '10',
                transDate: '2026-11-30',
              },
              {
                id: 'v2',
                caseId: 'c1',
                voucherType: 'RECEIPT',
                status: 'CANCELLED',
                amount: '10',
                transDate: '2026-11-30',
              },
            ],
      );
      const res = await service.findPage({});
      expect(cap.calls).toHaveLength(2);
      for (const { params } of cap.calls) expect(params).toEqual([['c1']]);
      expect(res.items.map((r) => r.warnings)).toEqual([
        ['SUSPECT_VOUCHER_ON_CANCELLED_CASE'],
        [],
      ]);
      expect(res.items.map((r) => r.caseCode)).toEqual(['PDV-001', 'PDV-001']);
    });
  });

  it('summary Thu / Chi tách riêng theo loại phiếu, bỏ phiếu đã hủy', async () => {
    await service.findPage({
      summary_keys: 'receiptAmount,paymentAmount',
    });
    const sql = cap.calls.map((c) => c.sql).join('\n');
    expect(sql).toMatch(
      /SUM\(CASE WHEN "v"\."voucher_type" = 'RECEIPT' AND "v"\."status" <> 'CANCELLED' THEN "v"\."amount" ELSE 0 END\), 0\) AS "receiptAmount"/,
    );
    expect(sql).toMatch(
      /SUM\(CASE WHEN "v"\."voucher_type" = 'PAYMENT' AND "v"\."status" <> 'CANCELLED' THEN "v"\."amount" ELSE 0 END\), 0\) AS "paymentAmount"/,
    );
  });
  it('summary signedAmount = thu − chi, bỏ phiếu đã hủy', async () => {
    await service.findPage({ summary_keys: 'signedAmount' });
    const sql = cap.calls.map((c) => c.sql).join('\n');
    expect(sql).toMatch(
      /SUM\(CASE WHEN "v"\."status" = 'CANCELLED' THEN 0 WHEN "v"\."voucher_type" = 'PAYMENT' THEN 0 - "v"\."amount" ELSE "v"\."amount" END\), 0\) AS "signedAmount"/,
    );
  });

  it('lọc cột Loại 4 giá trị và sort theo số tiền có dấu', async () => {
    await service.findPage({
      column_filters: JSON.stringify({ cashflowKind: ['EXPECTED_PAYMENT'] }),
      sort: '-signedAmount',
    });
    const { sql, params } = cap.calls[0];
    expect(sql).toContain(
      `(CASE WHEN "v"."status" = 'EXPECTED' THEN 'EXPECTED_' || "v"."voucher_type" ELSE "v"."voucher_type" END)`,
    );
    expect(params).toEqual(expect.arrayContaining(['EXPECTED_PAYMENT']));
    expect(sql).toMatch(
      /ORDER BY \(CASE WHEN "v"\."voucher_type" = 'PAYMENT' THEN 0 - "v"\."amount" ELSE "v"\."amount" END\) DESC/,
    );
  });
  it('xuất Excel dùng cùng thứ tự mặc định', async () => {
    await service.findForExport({ sort: ' ' }, 10);
    expect(cap.calls[0].sql).toContain(
      `ORDER BY (CASE WHEN "v"."status" = 'CANCELLED' THEN 1 ELSE 0 END) ASC, "v"."trans_date" DESC`,
    );
  });
  it('đã chọn sắp xếp thì không ép phiếu hủy xuống cuối', async () => {
    await service.findPage({ sort: 'transDate' });
    expect(cap.calls[0].sql).not.toContain('THEN 1 ELSE 0 END) ASC');
  });
  it('lọc Quá hạn qua column_filters.overdueBucket, giá trị lạ bị bỏ qua', async () => {
    await service.findPage({
      column_filters: JSON.stringify({ overdueBucket: ['D1_30', 'BOGUS'] }),
    });
    const { sql, params } = cap.calls[0];
    expect(sql).toContain(
      `("v"."voucher_type" = 'RECEIPT' AND "v"."status" = 'EXPECTED')`,
    );
    expect(sql).toMatch(
      /"v"\."trans_date" >= \$\d+ AND "v"\."trans_date" <= \$\d+/,
    );
    expect(params).not.toContain('BOGUS');
    cap.calls.length = 0;
    await service.findPage({
      column_filters: JSON.stringify({ overdueBucket: ['BOGUS'] }),
    });
    expect(cap.calls[0].sql).not.toContain("'EXPECTED')");
  });
  it('xuất Excel (findForExport) áp cùng lọc Loại và Quá hạn', async () => {
    await service.findForExport(
      {
        column_filters: JSON.stringify({
          cashflowKind: ['EXPECTED_RECEIPT'],
          overdueBucket: ['D90_PLUS'],
        }),
      },
      100,
    );
    const { sql, params } = cap.calls[0];
    expect(sql).toContain(`'EXPECTED_' || "v"."voucher_type"`);
    expect(sql).toContain(`"v"."status" = 'EXPECTED')`);
    expect(params).toEqual(expect.arrayContaining(['EXPECTED_RECEIPT']));
  });
  it('lọc và sắp xếp theo số phiếu dịch vụ (caseCode)', async () => {
    await service.findPage({
      column_filters: JSON.stringify({ caseCode: ['PDV-001'] }),
      sort: 'caseCode',
    });
    const { sql, params } = cap.calls[0];
    expect(sql).toContain(
      '(SELECT cg.case_code FROM cases_garage cg WHERE cg.id = "v"."case_id")',
    );
    expect(params).toEqual(expect.arrayContaining(['PDV-001']));
  });
});
