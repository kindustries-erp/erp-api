import type { EntityManager } from 'typeorm';
import { draftReceiptSupplier } from './garage-receipt-supplier.helper';

const setup = (
  catalog: Record<string, string>,
  order: object | null = null,
) => {
  const manager = {
    query: jest.fn((_sql: string, [ids]: [string[]]) =>
      Promise.resolve(
        ids
          .filter((id) => catalog[id])
          .map((id) => ({ id, name: catalog[id] })),
      ),
    ),
    findOne: jest.fn().mockResolvedValue(order),
    update: jest.fn(),
  };
  return { manager, em: manager as unknown as EntityManager };
};

describe('draftReceiptSupplier', () => {
  it('đơn đã chọn nhà cung cấp: bỏ lựa chọn của client, thiếu tên thì lấy từ danh mục', async () => {
    const { em } = setup({ a: 'NCC A', b: 'NCC B' });
    await expect(
      draftReceiptSupplier(em, { supplierId: 'a', supplierName: null }, 'b'),
    ).resolves.toEqual({ supplierId: 'a', supplierName: 'NCC A' });
  });

  it('đơn chỉ gõ tên: chưa chọn thì giữ tên, chọn rồi thì theo danh mục', async () => {
    const { em } = setup({ b: 'NCC B' });
    const order = { supplierId: null, supplierName: 'Minh A' };
    await expect(draftReceiptSupplier(em, order, undefined)).resolves.toEqual({
      supplierId: null,
      supplierName: 'Minh A',
    });
    await expect(draftReceiptSupplier(em, order, 'b')).resolves.toEqual({
      supplierId: 'b',
      supplierName: 'NCC B',
    });
    await expect(draftReceiptSupplier(em, order, 'x')).rejects.toThrow(
      /danh mục/,
    );
  });
});
