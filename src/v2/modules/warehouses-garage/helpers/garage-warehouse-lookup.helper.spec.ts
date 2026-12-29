import {
  assertSelectableWarehouse,
  onSiteWarehouseIds,
  pickingWarehouseIds,
  receivingWarehouseId,
  returningWarehouseId,
  transitWarehouseId,
} from './garage-warehouse-lookup.helper';

const ROWS = [
  { id: 'shop', purpose: 'WORKSHOP', isDefault: false },
  { id: 'main', purpose: 'MAIN', isDefault: true },
  { id: 'main2', purpose: 'MAIN', isDefault: false },
  { id: 'defect', purpose: 'DEFECT', isDefault: false },
  { id: 'transit', purpose: 'TRANSIT', isDefault: false },
];

const managerOf = (...results: unknown[][]) => {
  const loads = [...results];
  return {
    query: jest.fn(async (sql: string, _params?: unknown[]): Promise<any> => {
      if (sql.includes('FROM branches_management'))
        return [{ id: 'default-branch', name: 'Phú Quốc' }];
      if (sql.startsWith('INSERT')) return [];
      return loads.length > 1 ? loads.shift()! : loads[0];
    }),
  };
};

describe('garage-warehouse-lookup.helper', () => {
  it('nhập vào kho chính mặc định; xuất lấy kho xưởng rồi kho chính, không lấy hàng lỗi', async () => {
    const m = managerOf(ROWS);
    expect(await receivingWarehouseId(m, 'b1')).toBe('main');
    expect(await transitWarehouseId(m, 'b1')).toBe('transit');
    expect(await pickingWarehouseIds(m, 'b1')).toEqual([
      'shop',
      'main',
      'main2',
    ]);
    expect(await onSiteWarehouseIds(m, 'b1')).toEqual([
      'shop',
      'main',
      'main2',
      'defect',
    ]);
  });

  it('trả hàng về đúng kho đã lấy; kho đã đóng thì về kho chính', async () => {
    const m = managerOf(ROWS);
    expect(await returningWarehouseId(m, 'b1', 'defect')).toBe('defect');
    expect(await returningWarehouseId(m, 'b1', 'closed')).toBe('main');
    expect(m.query.mock.calls.at(-1)?.[0]).toContain('FOR KEY SHARE');
  });

  it('chứng từ không có chi nhánh dùng kho của chi nhánh mặc định', async () => {
    const m = managerOf(ROWS);
    await receivingWarehouseId(m, null);
    expect(m.query.mock.calls.at(-1)?.[1]).toEqual(['default-branch']);
  });

  it('chi nhánh mới chưa có kho: tạo sẵn rồi đọc lại', async () => {
    const m = managerOf([], ROWS);
    expect(await receivingWarehouseId(m, 'b2')).toBe('main');
    expect(
      m.query.mock.calls.filter(([sql]) => sql.startsWith('INSERT')),
    ).toHaveLength(1);
  });

  it('chỉ nhận kho đang dùng của chi nhánh, không nhận kho đang chuyển', async () => {
    const m = managerOf(ROWS);
    await expect(
      assertSelectableWarehouse(m, 'b1', 'defect'),
    ).resolves.toBeUndefined();
    await expect(assertSelectableWarehouse(m, 'b1', 'transit')).rejects.toThrow(
      'Hãy chọn lại kho',
    );
    await expect(assertSelectableWarehouse(m, 'b1', 'other')).rejects.toThrow(
      'Hãy chọn lại kho',
    );
    m.query.mockClear();
    await assertSelectableWarehouse(m, 'b1', null);
    expect(m.query).not.toHaveBeenCalled();
  });
});
