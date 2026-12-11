import { BadRequestException } from '@nestjs/common';
import {
  createSqlCapture,
  SqlCapture,
} from '@/common/testing/sql-capture.testing';
import { GARAGE_DEBT_BASELINE_DATE } from '../helpers/garage-debt-sql.helper';
import { TimeHorizonCasesService } from './time-horizon-cases.service';

describe('TimeHorizonCasesService (đọc sổ nợ)', () => {
  let cap: SqlCapture;
  let service: TimeHorizonCasesService;

  beforeEach(async () => {
    cap = await createSqlCapture();
    service = new TimeHorizonCasesService(cap.dataSource);
    cap.respond((sql) => {
      if (sql.includes('"cnt"') && sql.includes('"total"'))
        return [{ total: '300', paid: '100', balance: '200', cnt: 45 }];
      if (sql.includes('"group_key"'))
        return [
          {
            group_key: '51A-1',
            group_label: '51A-1',
            account_key: 'MAIN',
            license_plates: ['51A-1'],
            customer_names: 'An',
            balance: '50',
            cnt: 2,
          },
        ];
      return [
        {
          id: 'c1',
          caseId: 'c1',
          soChungTu: 'PS1',
          bienSoXe: '51A-1',
          accountKey: 'MAIN',
          totalAmount: '300',
          paidAmount: '100',
          balanceAmount: '200',
          agingDays: 12,
          status: 'Kết thúc',
          description: '',
        },
      ];
    });
  });

  it('đọc debts_garage RECEIVABLE (không kgara_*), lọc chi nhánh bằng tham số, kẹp mốc, điều kiện mốc trên ngày tính nợ', async () => {
    await service.findCases({
      horizon: 'nextMonthDue',
      branchId: 'b1',
      dateFrom: '2020-01-01',
    });

    expect(cap.calls).toHaveLength(3);
    for (const { sql, params } of cap.calls) {
      expect(sql).toContain('FROM "debts_garage" "d"');
      expect(sql).not.toContain('kgara_');
      expect(sql).toContain('(CURRENT_DATE - DATE(d.due_base_date)) > 7');
      expect(sql).not.toContain("'b1'");
      expect(params).toEqual(
        expect.arrayContaining(['RECEIVABLE', 'b1', GARAGE_DEBT_BASELINE_DATE]),
      );
      expect(params).not.toContain('2020-01-01');
    }
  });

  it('trả items, pagination, summary và top theo xe mặc định (có groupKey, tỷ trọng)', async () => {
    const res = await service.findCases({
      horizon: 'nextMonthDue',
      page: 2,
      pageSize: 20,
    });

    expect(res.items[0]).toMatchObject({
      id: 'c1',
      bienSoXe: '51A-1',
      balanceAmount: 200,
      agingDays: 12,
    });
    expect(res.pagination).toMatchObject({ page: 2, pageSize: 20, total: 45 });
    expect(res.extraData.summary).toMatchObject({
      horizonLabel: 'Trong hạn chuẩn (8–30 ngày)',
      receivableAmount: 200,
      receivableTotalAmount: 300,
      receivedAmount: 100,
      receivableCount: 45,
    });
    expect(res.extraData.summary.topPartners[0]).toMatchObject({
      groupBy: 'vehicle',
      groupKey: '51A-1',
      partnerCode: '51A-1',
      partnerName: 'An',
      partnerType: 'VEHICLE',
      sharePercentage: 25,
    });
    const top = cap.calls.find((c) => c.sql.includes('"group_key"'))!;
    expect(top.sql).toContain(
      "GROUP BY COALESCE(NULLIF(UPPER(TRIM(d.license_plate)), '')",
    );
    expect(top.sql).toContain('HAVING SUM(d.balance_amount) > 0');
  });

  it('groupBy=customer: top theo (tài khoản, mã khách), mã bỏ tiền tố tài khoản', async () => {
    cap.respond((sql) =>
      sql.includes('"group_key"')
        ? [
            {
              group_key: 'OJ|KH1',
              group_label: 'An',
              account_key: 'OJ',
              balance: '50',
              cnt: 1,
            },
          ]
        : [],
    );
    const res = await service.findCases({
      horizon: 'nextWeekDue',
      groupBy: 'customer',
    });
    expect(res.extraData.summary.topPartners[0]).toMatchObject({
      accountKey: 'OJ',
      partnerCode: 'KH1',
      partnerType: 'CUSTOMER',
    });
  });

  it('tìm kiếm là tham số; sort lạ rơi về agingDays; pageSize bị kẹp 200', async () => {
    await service.findCases({
      horizon: 'nextWeekDue',
      search: "x'; DROP",
      sortBy: 'x; DROP TABLE',
      pageSize: 9999,
    });

    const data = cap.calls.find((c) => c.sql.includes('ORDER BY'))!;
    expect(data.sql).toContain('ORDER BY g."agingDays" DESC');
    expect(data.sql).toMatch(/LIMIT 200$/);
    expect(data.sql).not.toContain('DROP');
    expect(data.params).toContain("%x'; DROP%");
  });

  it('ngày sai định dạng thì 400', async () => {
    await expect(
      service.findCases({ horizon: 'nextWeekDue', dateFrom: '01/10/2026' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
