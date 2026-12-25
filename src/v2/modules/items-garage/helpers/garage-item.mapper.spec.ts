import { GarageItem } from '../entities/garage-item.entity';
import {
  toGarageItemEntityFields,
  toGarageItemResponse,
} from './garage-item.mapper';

describe('GarageItem mapper', () => {
  const createdAt = new Date('2026-01-01T00:00:00.000Z');

  it('trả response DTO, không lộ isDeleted và nameNormalized', () => {
    const entity = {
      id: 'id-1',
      itemCode: 'PT-1',
      itemName: 'Lọc dầu',
      nameNormalized: 'loc dau',
      source: 'AI',
      isActive: true,
      isDeleted: false,
      createdAt,
      updatedAt: createdAt,
    } as GarageItem;

    expect(toGarageItemResponse(entity)).toEqual({
      id: 'id-1',
      extraData: {},
      itemCode: 'PT-1',
      itemName: 'Lọc dầu',
      unit: undefined,
      itemType: undefined,
      isOutsourced: false,
      isInvoiceOnly: false,
      itemGroup: null,
      unitPrice: null,
      purchasePrice: null,
      inventoryAccountId: null,
      revenueAccountId: null,
      cogsAccountId: null,
      effectiveAccounts: {
        inventoryAccountId: null,
        revenueAccountId: null,
        cogsAccountId: null,
        sources: {
          inventoryAccountId: null,
          revenueAccountId: null,
          cogsAccountId: null,
        },
      },
      source: 'AI',
      isActive: true,
      createdAt,
      updatedAt: createdAt,
    });
  });

  it('chuẩn hóa mã và tự tính tên không dấu', () => {
    expect(
      toGarageItemEntityFields({
        itemCode: ' vt-dau ',
        itemName: ' Dầu  nhớt ',
      }),
    ).toEqual({
      itemCode: 'VT-DAU',
      itemName: 'Dầu nhớt',
      nameNormalized: 'dau nhot',
    });
  });

  it('trả đơn giá dạng số và nhóm sản phẩm', () => {
    const entity = {
      id: 'id-2',
      itemCode: 'DV-1',
      itemName: 'Thay dầu',
      nameNormalized: 'thay dau',
      itemGroup: 'DV-S',
      unitPrice: '150000.50',
      purchasePrice: '90000.00',
      source: 'SEED',
      isActive: true,
      createdAt,
      updatedAt: createdAt,
    } as GarageItem;

    expect(toGarageItemResponse(entity)).toMatchObject({
      itemGroup: 'DV-S',
      unitPrice: 150000.5,
      purchasePrice: 90000,
    });
  });

  it('ghi đơn giá dạng chuỗi 2 số lẻ; null là xóa giá', () => {
    expect(toGarageItemEntityFields({ unitPrice: 150000.5 })).toEqual({
      unitPrice: '150000.50',
    });
    expect(toGarageItemEntityFields({ unitPrice: null })).toEqual({
      unitPrice: null,
    });
    expect(
      toGarageItemEntityFields({
        purchasePrice: 90000.5,
        unitPrice: undefined,
      }),
    ).toEqual({ purchasePrice: '90000.50' });
    expect(toGarageItemEntityFields({ purchasePrice: null })).toEqual({
      purchasePrice: null,
    });
  });

  it('nhóm sản phẩm chuẩn hóa chữ hoa; chuỗi rỗng hoặc null là xóa nhóm', () => {
    expect(toGarageItemEntityFields({ itemGroup: ' dv-scc ' })).toEqual({
      itemGroup: 'DV-SCC',
    });
    expect(toGarageItemEntityFields({ itemGroup: '' })).toEqual({
      itemGroup: null,
    });
    expect(toGarageItemEntityFields({ itemGroup: null })).toEqual({
      itemGroup: null,
    });
  });

  it('chỉ giữ các key được truyền', () => {
    expect(toGarageItemEntityFields({})).toEqual({});
  });
});
