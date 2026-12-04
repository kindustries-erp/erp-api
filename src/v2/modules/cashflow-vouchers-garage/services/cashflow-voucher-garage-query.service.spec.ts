import { NotFoundException } from '@nestjs/common';
import {
  createSqlCapture,
  type SqlCapture,
} from '@/common/testing/sql-capture.testing';
import { AbstractCashflowVoucherQueryService } from '@/v2/core/cashflow-vouchers-core';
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

  it('sắp xếp mặc định theo ngày giảm dần, kèm tie-breaker id', async () => {
    await service.findPage({ branchId: 'b1' });
    expect(cap.calls[0].sql).toContain(
      'ORDER BY "v"."trans_date" DESC, "v"."id" ASC',
    );
  });

  it('findOne: phiếu khác chi nhánh coi như không tồn tại', async () => {
    cap.respond(() => []);
    await expect(service.findOne('b1', 'v1')).rejects.toThrow(
      NotFoundException,
    );
    expect(cap.calls[0].params).toEqual(expect.arrayContaining(['v1', 'b1']));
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
          ? [{ id: 'c1', status: 'CANCELLED', totalWithTax: '1000' }]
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
});
