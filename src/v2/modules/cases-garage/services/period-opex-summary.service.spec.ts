import {
  PeriodOpexSummaryService,
  summarizeOpexRows,
} from './period-opex-summary.service';

const row = (categoryKey: string, amount: string, note: string | null = null) =>
  ({ categoryKey, categoryName: categoryKey, amount, note }) as never;

describe('PeriodOpexSummaryService', () => {
  it('chia nhóm như P&L, bỏ hoa hồng tính động, cắt khoảng trắng ghi chú', () => {
    const out = summarizeOpexRows([
      row('VAT_TU_TIEU_HAO', '50.00', ' ghi chú '),
      row('HHBH', '20'),
      row('NHAN_SU', '100', '   '),
      row('LAI_VAY', '10'),
      row('HOA_HONG_KHAC', '5'),
      row('HOA_HONG_SALE', '999'),
      row('HOA_HONG_DV', '999'),
    ]);
    expect(out.directCost).toEqual({
      total: 50,
      items: [
        {
          categoryKey: 'VAT_TU_TIEU_HAO',
          categoryName: 'VAT_TU_TIEU_HAO',
          amount: 50,
          note: 'ghi chú',
        },
      ],
    });
    expect(out.selling.total).toBe(20);
    expect(out.opex.total).toBe(100);
    expect(out.opex.items[0]).not.toHaveProperty('note');
    expect(out.financial.total).toBe(10);
    expect(out.commission.total).toBe(5);
  });

  it('đọc sổ chi phí V2 theo tháng, bỏ dòng đã xóa', async () => {
    const find = jest.fn().mockResolvedValue([row('NHAN_SU', '7')]);
    const service = new PeriodOpexSummaryService({
      getRepository: () => ({ find }),
    } as never);
    const out = await service.forMonth({ year: 2026, month: 11 });
    expect(find).toHaveBeenCalledWith({
      where: { periodYear: 2026, periodMonth: 11, isDeleted: false },
      order: { createdAt: 'ASC' },
    });
    expect(out.opex.total).toBe(7);
  });

  it('từ 01/2027 bỏ khấu hao nhập tay, lấy số đã chốt ở sổ tài sản', async () => {
    const find = jest
      .fn()
      .mockResolvedValue([row('KHAU_HAO', '900'), row('NHAN_SU', '7')]);
    const query = jest
      .fn()
      .mockResolvedValueOnce([{ id: 'pq', name: 'Phổ Quang' }])
      .mockResolvedValueOnce([{ period: '2027-01', amount: 400 }]);
    const service = new PeriodOpexSummaryService({
      getRepository: () => ({ find }),
      manager: { query },
    } as never);
    const out = await service.forMonth({ year: 2027, month: 1 });
    expect(out.opex.total).toBe(407);
    expect(query.mock.calls[1][1]).toEqual(['2027-01-01', '2027-01-01', 'pq']);

    const before = await service.forMonth({ year: 2026, month: 12 });
    expect(before.opex.total).toBe(907);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('từ 02/2027: Garage đã chốt lương thì thay số nhân sự nhập tay, chưa chốt thì giữ', async () => {
    const payroll = jest.fn().mockResolvedValue([]);
    const query = jest.fn((sql: string) =>
      sql.includes('branches_management')
        ? Promise.resolve([{ id: 'pq', name: 'Phổ Quang' }])
        : sql.includes('payroll_runs_finance')
          ? (payroll() as Promise<unknown>)
          : Promise.resolve([]),
    );
    const find = () =>
      Promise.resolve([row('NHAN_SU', '90'), row('DIEN_NUOC', '5')]);
    const service = new PeriodOpexSummaryService({
      getRepository: () => ({ find }),
      manager: { query },
    } as never);
    const ref = { year: 2027, month: 2 };
    expect((await service.forMonth(ref)).opex.total).toBe(95);
    payroll.mockResolvedValue([{ period: '2027-02', amount: 70 }]);
    expect((await service.forMonth(ref)).opex.total).toBe(75);
  });
});
