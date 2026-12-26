import { fakeManager } from '../testing/fake-manager';
import { FixedAssetCommandService } from './fixed-asset-command.service';
import { OpeningAssetService } from './opening-asset.service';

jest.mock('@/v2/core/platform/branches', () => ({
  assertBranchExists: jest.fn(),
  assertBranchIdsExist: jest.fn(),
}));

const setup = (sql: Parameters<typeof fakeManager>[1] = []) => {
  const db = fakeManager(
    {
      FixedAssetCategory: [
        {
          id: 'c1',
          code: 'MM',
          assetClass: 'FIXED_ASSET',
          assetAccountId: 'tk211',
          accumulatedAccountId: 'tk214',
          expenseAccountId: 'tk6424',
          isDeleted: false,
          isActive: true,
        },
      ],
    },
    [...sql!, ['branches_management', [{ id: 'pq', code: 'PQ01' }]]],
  );
  const command = new FixedAssetCommandService(db.dataSource);
  return { ...db, service: new OpeningAssetService(db.dataSource, command) };
};
const dto = (over = {}) =>
  ({
    name: ' Cầu nâng ',
    categoryId: 'c1',
    invoiceFlag: 0,
    originalCost: 60_000_000,
    openingAccumulated: 12_000_000,
    months: 60,
    openingMonths: 12,
    inUseDate: '2026-01-01',
    ...over,
  }) as never;
const excelRow = (over = {}) => [
  {
    rowNumber: 2,
    data: {
      assetCode: null,
      name: 'Cầu nâng',
      categoryCode: 'MM',
      branchCode: 'PQ01',
      invoice: 'Có',
      originalCost: 60_000_000,
      openingAccumulated: 12_000_000,
      months: 60,
      openingMonths: 12,
      inUseDate: new Date(2026, 0, 1),
      ...over,
    },
  },
];
const validate = (
  t: ReturnType<typeof setup>,
  rows: unknown,
  branchId?: string,
) =>
  (
    t.service as unknown as {
      validateBusiness: (
        r: unknown,
        c: unknown,
      ) => Promise<{ message: string }[]>;
    }
  ).validateBusiness(rows, { actorId: 'u', branchId });

describe('OpeningAssetService', () => {
  it('nhập từng món: chia phần còn lại cho số tháng còn lại, tự cấp mã', async () => {
    const t = setup();
    await t.service.create(dto(), 'pq', 'u');
    expect(t.saved[0]).toMatchObject({
      assetCode: 'TSCD-20261231-001',
      name: 'Cầu nâng',
      sourceType: 'OPENING',
      accumulated: 12_000_000,
      chargedMonths: 12,
      monthlyAmount: 1_000_000,
      startPeriod: '2027-01-01',
    });
  });

  it('chặn mã trùng, chi nhánh đã chốt và thiếu chi nhánh', async () => {
    await expect(
      setup([['upper(asset_code)', [{ code: 'A1' }]]]).service.create(
        dto({ assetCode: 'a1' }),
        'pq',
        'u',
      ),
    ).rejects.toThrow('A1 đã có');
    await expect(
      setup([['max(period)', [{ period: '2027-01-01' }]]]).service.create(
        dto(),
        'pq',
        'u',
      ),
    ).rejects.toThrow('đã chốt');
    expect(() => setup().service.create(dto(), undefined, 'u')).toThrow(
      'chọn chi nhánh',
    );
  });

  it('Excel: dòng đúng không lỗi; sai nhóm, sai chi nhánh báo theo dòng', async () => {
    await expect(validate(setup(), excelRow(), 'pq')).resolves.toEqual([]);
    const wrong = await validate(
      setup(),
      excelRow({ categoryCode: 'XX', branchCode: 'YY' }),
    );
    expect(wrong.map((e) => e.message)).toEqual([
      'Không có nhóm XX đang dùng',
      'Không có chi nhánh YY',
    ]);
    const other = await validate(setup(), excelRow(), 'dt');
    expect(other[0].message).toBe('Khác chi nhánh đang chọn');
  });
});
