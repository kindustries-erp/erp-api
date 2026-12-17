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
});
