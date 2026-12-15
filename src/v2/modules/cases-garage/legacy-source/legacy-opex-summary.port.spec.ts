import { GarageOpexService } from '@/kgara-api-core/services/garage-opex.service';
import { fromOpexSummary, LegacyOpexSummary } from './legacy-opex-summary.port';

const v1 = {
  directCost: {
    total: 50,
    ojTotal: 0,
    items: [
      {
        id: '1',
        categoryKey: 'VAT_TU',
        categoryName: 'Vật tư',
        amount: 50,
        ojAmount: 0,
        note: ' ghi chú ',
      },
    ],
  },
  selling: { total: 20, ojTotal: 0, items: [] },
  opex: {
    total: 100,
    ojTotal: 0,
    items: [
      {
        id: '2',
        categoryKey: 'NHAN_SU',
        categoryName: 'Nhân sự',
        amount: 100,
        ojAmount: 0,
        note: null,
      },
    ],
  },
  financialExpense: { total: 10, ojTotal: 0, items: [] },
  commission: { total: 0, ojTotal: 0, items: [] },
};

describe('LegacyOpexSummary', () => {
  it('đổi sang dạng V2: bỏ id và phần OJ, giữ ghi chú đã cắt khoảng trắng', () => {
    const out = fromOpexSummary(v1 as never);
    expect(out.directCost).toEqual({
      total: 50,
      items: [
        {
          categoryKey: 'VAT_TU',
          categoryName: 'Vật tư',
          amount: 50,
          note: 'ghi chú',
        },
      ],
    });
    expect(out.opex.items[0]).toEqual({
      categoryKey: 'NHAN_SU',
      categoryName: 'Nhân sự',
      amount: 100,
    });
    expect(out.financial.total).toBe(10);
    expect(out.selling.total).toBe(20);
  });

  it('gọi V1 theo năm, tháng; tra service không strict', async () => {
    const service = { getSummaryByPeriod: jest.fn().mockResolvedValue(v1) };
    const moduleRef = { get: jest.fn().mockReturnValue(service) };
    const port = new LegacyOpexSummary(moduleRef as never);
    const out = await port.forMonth({ year: 2026, month: 11 });
    expect(moduleRef.get).toHaveBeenCalledWith(GarageOpexService, {
      strict: false,
    });
    expect(service.getSummaryByPeriod).toHaveBeenCalledWith(2026, 11);
    expect(out.opex.total).toBe(100);
  });
});
