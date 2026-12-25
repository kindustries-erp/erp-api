import type { EntityManager } from 'typeorm';
import type { GarageGoodsReceipt } from '../entities/garage-goods-receipt.entity';
import {
  draftReceiptSupplier,
  settleReceiptSupplier,
} from './garage-receipt-supplier.helper';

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
const receipt = (patch: object) =>
  ({ garageProcurementOrderId: 'o1', ...patch }) as GarageGoodsReceipt;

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

describe('settleReceiptSupplier', () => {
  it('chưa có nhà cung cấp trong danh mục thì không cho nhập kho', async () => {
    const { em } = setup({}, { id: 'o1', supplierId: null });
    await expect(
      settleReceiptSupplier(em, receipt({ supplierId: null })),
    ).rejects.toThrow(/chọn nhà cung cấp/);
    await expect(
      settleReceiptSupplier(em, receipt({ supplierId: 'da-xoa' })),
    ).rejects.toThrow(/chọn nhà cung cấp/);
  });

  it('đơn chỉ gõ tên thì nhận nhà cung cấp của phiếu', async () => {
    const { em, manager } = setup(
      { b: 'NCC B' },
      { id: 'o1', supplierId: null, supplierName: 'Minh A' },
    );
    await settleReceiptSupplier(em, receipt({ supplierId: 'b' }));
    expect(manager.update).toHaveBeenCalledWith(expect.anything(), 'o1', {
      supplierId: 'b',
      supplierName: 'NCC B',
    });
  });

  it('phiếu khác của đơn đã chốt nhà cung cấp trước: phiếu này theo đơn', async () => {
    const { em, manager } = setup(
      { a: 'NCC A', b: 'NCC B' },
      { id: 'o1', supplierId: 'a', supplierName: 'NCC A' },
    );
    const target = receipt({ supplierId: null, supplierName: 'Minh A' });
    await settleReceiptSupplier(em, target);
    expect(target).toMatchObject({ supplierId: 'a', supplierName: 'NCC A' });
    expect(manager.update).not.toHaveBeenCalled();
  });
});
