import { loadLegacyPeriodVouchers } from './legacy-period-vouchers.reader';

describe('loadLegacyPeriodVouchers', () => {
  it('tham số hóa kỳ và chi nhánh, cắt giờ khỏi ngày', async () => {
    const m = { query: jest.fn().mockResolvedValue([]) };
    await loadLegacyPeriodVouchers(m as never, {
      from: '2026-11-01',
      to: '2026-11-30T23:59:59',
      branchId: 'b1',
    });
    const [sql, params] = m.query.mock.calls[0] as [string, unknown[]];
    expect(params).toEqual(['2026-11-01', '2026-11-30', 'b1']);
    expect(sql).toContain('FROM cashflow_vouchers_garage v');
    expect(sql).toContain('v.is_deleted = false');
    expect(sql).toContain('COALESCE(v.branch_id, k.branch_id) = $3::uuid');
    expect(sql).not.toMatch(/kgara_cashflow_vouchers|kgara_cases/);
  });

  it('thiếu kỳ, chi nhánh thì truyền null; đổi dòng sang dạng phiếu', async () => {
    const m = {
      query: jest.fn().mockResolvedValue([
        {
          voucher_code: 'PT-1',
          trans_date: '2026-11-02',
          voucher_type: 'RECEIPT',
          payment_status: null,
          payment_content: 'Thu tiền',
          partner_name: null,
          license_plate: '51A-1',
          so_chung_tu: 'GR-1',
          payment_method: 'CASH',
          note: null,
          amount: '1500.00',
        },
      ]),
    };
    const rows = await loadLegacyPeriodVouchers(m as never, {});
    expect(m.query.mock.calls[0][1]).toEqual([null, null, null]);
    expect(rows).toEqual([
      {
        voucherCode: 'PT-1',
        transDate: '2026-11-02',
        type: 'RECEIPT',
        paymentStatus: null,
        paymentContent: 'Thu tiền',
        partnerName: '',
        licensePlate: '51A-1',
        soChungTu: 'GR-1',
        paymentMethod: 'CASH',
        note: '',
        amount: 1500,
      },
    ]);
  });
});
