import { BadRequestException } from '@nestjs/common';
import {
  createSqlCapture,
  SqlCapture,
} from '@/common/testing/sql-capture.testing';
import {
  GARAGE_DEBT_BASELINE_DATE,
  LEDGER_COUNTED_PAID_SQL,
  LEDGER_OVERPAID_SQL,
  LEDGER_SUPPLIER_EXCESS_SQL,
} from '../helpers/garage-debt-sql.helper';
import { DebtExcessCasesService } from './debt-excess-cases.service';

describe('DebtExcessCasesService (đọc sổ nợ)', () => {
  let cap: SqlCapture;
  let service: DebtExcessCasesService;

  beforeEach(async () => {
    cap = await createSqlCapture();
    service = new DebtExcessCasesService(cap.dataSource);
    cap.respond((sql) =>
      sql.includes('"cnt"')
        ? [{ total: '300', paid: '450', excess: '150', cnt: 21 }]
        : [
            {
              id: 'c1',
              caseId: 'c1',
              caseCode: 'PS1',
              licensePlate: '51A-1',
              partyNames: 'NCC mẫu',
              dueBaseDate: '2026-08-01',
              totalAmount: '300',
              paidAmount: '450',
              excessAmount: '150',
            },
          ],
    );
  });

  it.each([
    ['over-collected', 'RECEIVABLE', LEDGER_OVERPAID_SQL],
    ['over-paid', 'PAYABLE', LEDGER_OVERPAID_SQL],
    ['supplier-excess', 'PAYABLE', LEDGER_SUPPLIER_EXCESS_SQL],
  ] as const)(
    '%s: đúng chiều nợ, chỉ lấy dòng vượt, lọc chi nhánh bằng tham số, kẹp mốc',
    async (kind, direction, excess) => {
      await service.findCases({
        kind,
        branchId: 'b1',
        dateFrom: '2020-01-01',
      });

      expect(cap.calls).toHaveLength(2);
      for (const { sql, params } of cap.calls) {
        expect(sql).toContain('FROM "debts_garage" "d"');
        expect(sql).not.toContain('kgara_');
        expect(sql).toContain('d.excluded = false');
        expect(sql).toContain(`${excess} > 0`);
        expect(sql).not.toContain("'b1'");
        expect(params).toEqual(
          expect.arrayContaining([direction, 'b1', GARAGE_DEBT_BASELINE_DATE]),
        );
        expect(params).not.toContain('2020-01-01');
      }
    },
  );

  it('chi vượt phần NCC hiện số thực chi; hai loại kia hiện số đã tính', async () => {
    await service.findCases({ kind: 'supplier-excess' });
    expect(cap.calls[0].sql).toContain('SUM(d.settled_amount)');

    cap.calls.length = 0;
    await service.findCases({ kind: 'over-paid' });
    expect(cap.calls[0].sql).toContain(`SUM(${LEDGER_COUNTED_PAID_SQL})`);
  });

  it('trả items, phân trang và tổng', async () => {
    const res = await service.findCases({
      kind: 'over-paid',
      page: 2,
      pageSize: 20,
    });

    expect(res.items[0]).toEqual({
      id: 'c1',
      caseId: 'c1',
      caseCode: 'PS1',
      licensePlate: '51A-1',
      customerName: '',
      partyNames: 'NCC mẫu',
      dueBaseDate: '2026-08-01',
      totalAmount: 300,
      paidAmount: 450,
      excessAmount: 150,
    });
    expect(res.pagination).toMatchObject({ page: 2, pageSize: 20, total: 21 });
    expect(res.extraData.summary).toEqual({
      kind: 'over-paid',
      totalAmount: 300,
      paidAmount: 450,
      excessAmount: 150,
      caseCount: 21,
    });
  });

  it('tìm kiếm là tham số; sort lạ rơi về số vượt giảm dần; pageSize bị kẹp 200', async () => {
    await service.findCases({
      kind: 'over-paid',
      search: "x'; DROP",
      sortBy: 'constructor',
      pageSize: 9999,
    });
    const data = cap.calls.find((c) => c.sql.includes('ORDER BY'))!;
    expect(data.sql).toContain('ORDER BY g."excessAmount" DESC');
    expect(data.sql).toMatch(/LIMIT 200$/);
    expect(data.sql).not.toContain('DROP');
    expect(data.params).toContain("%x'; DROP%");
  });

  it('ngày sai định dạng thì 400', async () => {
    await expect(
      service.findCases({ kind: 'over-paid', dateFrom: '01/10/2026' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
