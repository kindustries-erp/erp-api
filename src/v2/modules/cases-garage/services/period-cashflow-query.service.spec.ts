import { PeriodCashflowQueryService } from './period-cashflow-query.service';

const voucher = (
  code: string,
  type: string,
  status: string | null,
  amount: number,
) => ({
  voucher_code: code,
  trans_date: '2026-11-02',
  voucher_type: type,
  payment_status: status,
  amount,
});

function setup(rows: unknown[] = []) {
  const query = jest.fn().mockResolvedValue(rows);
  const debts = {
    customerRows: jest.fn().mockResolvedValue([{ licensePlate: 'A' }]),
    supplierRows: jest.fn().mockResolvedValue([{ licensePlate: 'B' }]),
  };
  return {
    service: new PeriodCashflowQueryService(
      { manager: { query } } as never,
      debts as never,
    ),
    query,
    debts,
  };
}

describe('PeriodCashflowQueryService', () => {
  it('phân nhóm phiếu, bỏ phiếu hủy, cộng tổng', async () => {
    const t = setup([
      voucher('PT1', 'RECEIPT', null, 100),
      voucher('PT2', 'RECEIPT', 'EXPECTED', 40),
      voucher('PT3', 'RECEIPT', 'CANCELLED', 999),
      voucher('PC1', 'PAYMENT', 'PENDING', 30),
      voucher('PC2', 'PAYMENT', 'PAID', 25),
    ]);
    const out = await t.service.load({
      from: '2026-11-01',
      to: '2026-11-30',
      branchId: 'b1',
    });
    expect(out.vouchers.map((v) => [v.voucherCode, v.category])).toEqual([
      ['PT1', 'ACTUAL_IN'],
      ['PT2', 'EXPECTED_IN'],
      ['PC1', 'PLANNED_OUT'],
      ['PC2', 'ACTUAL_OUT'],
    ]);
    expect(out.totals).toEqual({
      actualIn: 100,
      expectedIn: 40,
      actualOut: 25,
      plannedOut: 30,
      net: 75,
    });
    expect(t.query.mock.calls[0][1]).toEqual([
      '2026-11-01',
      '2026-11-30',
      'b1',
    ]);
  });

  it('kỳ trước: cùng chi nhánh, đọc phiếu và công nợ của kỳ trước', async () => {
    const t = setup([voucher('PT1', 'RECEIPT', null, 10)]);
    const prev = await t.service.loadPrevious({
      from: '2026-11-01',
      to: '2026-11-30',
      branchId: 'b1',
    });
    const range = { from: '2026-10-01', to: '2026-10-31' };
    expect(prev?.range).toEqual(range);
    expect(t.query.mock.calls[0][1]).toEqual([
      '2026-10-01',
      '2026-10-31',
      'b1',
    ]);
    expect(t.debts.customerRows).toHaveBeenCalledWith({
      ...range,
      branchId: 'b1',
    });
    expect(t.debts.supplierRows).toHaveBeenCalledWith({
      ...range,
      branchId: 'b1',
    });
    expect(prev?.vouchers).toHaveLength(1);
    expect(prev?.customerRows).toEqual([{ licensePlate: 'A' }]);
  });

  it('kỳ trước bắt đầu trước mốc theo dõi thì không có', async () => {
    const t = setup();
    await expect(
      t.service.loadPrevious({ from: '2026-07-01', to: '2026-07-31' }),
    ).resolves.toBeUndefined();
    expect(t.query).not.toHaveBeenCalled();
  });
});
