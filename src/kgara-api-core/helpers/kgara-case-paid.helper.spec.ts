import {
  attachCasePaidAdjustment,
  casePaidCostSql,
  loadCasePaidExtras,
  paidAdjustmentOf,
  resolveRecordedCaseCost,
} from './kgara-case-paid.helper';

describe('kgara-case-paid.helper', () => {
  it('đã chi = settlement PAYMENT + phiếu 6.1, 6.2 và khoản ghi nhận, không gồm HH chung', () => {
    const sql = casePaidCostSql('case');

    expect(sql).toContain(`ps."case_id" = "case"."id"`);
    expect(sql).toContain(`ps."settlement_type" = 'PAYMENT'`);
    expect(sql).toContain('"kgara_cashflow_vouchers"');
    expect(sql).toContain('"commission_settlements_garage"');
    expect(sql).toContain('6.1. HH môi giới');
    expect(sql).not.toContain('6.3. HH chung');
  });

  it('đã chi trừ phần chi thường vượt phần NCC, tính từ số phải trả của phiếu', () => {
    const sql = casePaidCostSql('case');

    expect(sql).toContain('"debts_garage"');
    expect(sql).toContain(`"case"."chi_phi"`);
    expect(sql).toContain('"kgara_gross_profit"');
  });

  it('chỉ trả vụ việc có hoa hồng đã trả hoặc chi vượt; số cộng thêm có thể âm', async () => {
    const runner = {
      query: jest.fn().mockResolvedValue([
        { caseId: 'a', commissionPaid: '1500000', supplierExcess: '0' },
        { caseId: 'b', commissionPaid: '0', supplierExcess: '0' },
        { caseId: 'c', commissionPaid: '100', supplierExcess: '400' },
      ]),
    };

    const result = await loadCasePaidExtras(runner, ['a', 'b', 'c']);

    expect([...result.keys()]).toEqual(['a', 'c']);
    expect(paidAdjustmentOf(result.get('a'))).toBe(1500000);
    expect(paidAdjustmentOf(result.get('c'))).toBe(-300);
    expect(paidAdjustmentOf(result.get('b'))).toBe(0);
    expect(runner.query.mock.calls[0][1]).toEqual([['a', 'b', 'c']]);
  });

  it('chia lô 2000 và không truy vấn khi không có vụ việc', async () => {
    const runner = { query: jest.fn().mockResolvedValue([]) };

    await loadCasePaidExtras(runner, []);
    expect(runner.query).not.toHaveBeenCalled();

    const ids = Array.from({ length: 2001 }, (_, i) => String(i));
    await loadCasePaidExtras(runner, ids);
    expect(runner.query).toHaveBeenCalledTimes(2);
  });

  it('chi phí ghi nhận: phiếu có số thì dùng (kể cả 0), không có mới đọc bảng lãi gộp', async () => {
    const runner = {
      query: jest.fn().mockResolvedValue([{ cost: '2500000.00' }]),
    };

    await expect(
      resolveRecordedCaseCost(runner, { chiPhi: '900' }),
    ).resolves.toBe(900);
    await expect(resolveRecordedCaseCost(runner, { chiPhi: 0 })).resolves.toBe(
      0,
    );
    expect(runner.query).not.toHaveBeenCalled();

    await expect(
      resolveRecordedCaseCost(runner, {
        chiPhi: null,
        hdPhieuDichVuId: 'hd-1',
        soChungTu: 'PDV-1',
      }),
    ).resolves.toBe(2500000);
    expect(runner.query.mock.calls[0][1]).toEqual(['hd-1', 'PDV-1']);

    runner.query.mockResolvedValueOnce([]);
    await expect(resolveRecordedCaseCost(runner, {})).resolves.toBe(0);
  });

  it('gắn số điều chỉnh đã chi cho từng vụ việc, vụ không có thì 0', async () => {
    const runner = {
      query: jest
        .fn()
        .mockResolvedValue([
          { caseId: 'a', commissionPaid: '100', supplierExcess: '30' },
        ]),
    };
    const cases: { id: string; paidAdjustment?: number }[] = [
      { id: 'a' },
      { id: 'b' },
    ];

    await attachCasePaidAdjustment(runner, cases);

    expect(cases.map((c) => c.paidAdjustment)).toEqual([70, 0]);
  });
});
