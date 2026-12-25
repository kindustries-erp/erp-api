import type { EntityManager } from 'typeorm';
import { fillSupplierNames, readSupplierNames } from './garage-supplier.helper';

const setup = (rows: { id: string; name: string }[]) => {
  const query = jest.fn().mockResolvedValue(rows);
  return { query, manager: { query } as unknown as EntityManager };
};

describe('readSupplierNames', () => {
  it('bỏ id trống và id trùng; không có id thì không gọi DB', async () => {
    const { query, manager } = setup([{ id: 'a', name: 'NCC A' }]);
    await expect(readSupplierNames(manager, [null, ''])).resolves.toEqual(
      new Map(),
    );
    expect(query).not.toHaveBeenCalled();
    const names = await readSupplierNames(manager, ['a', 'a', undefined]);
    expect(names.get('a')).toBe('NCC A');
    expect(query).toHaveBeenCalledWith(expect.any(String), [['a']]);
  });
});

describe('fillSupplierNames', () => {
  it('chỉ điền dòng có mã mà thiếu tên', async () => {
    const { query, manager } = setup([{ id: 'a', name: 'NCC A' }]);
    const rows = [
      { supplierId: 'a', supplierName: ' ' },
      { supplierId: 'b', supplierName: 'Tên riêng' },
      { supplierId: null, supplierName: 'Gõ tay' },
    ];
    await fillSupplierNames(manager, rows);
    expect(rows.map((r) => r.supplierName)).toEqual([
      'NCC A',
      'Tên riêng',
      'Gõ tay',
    ]);
    expect(query).toHaveBeenCalledWith(expect.any(String), [['a']]);
  });
});
