import {
  isReplacementOrAdjustment,
  mapPortalListItem,
  readPortalListStatus,
  toPortalIdentity,
} from './portal-list-item.mapper';

const raw = {
  __taxInvoiceType: 'STANDARD' as const,
  shdon: 1847,
  khhdon: 'C26MSP',
  tdlap: '2026-12-10T00:00:00.000+07:00',
  tthai: '3',
  ttxly: 5,
  nbmst: '0101',
  nbten: 'CÔNG TY A',
  nmmst: '0202',
  nmten: 'CÔNG TY B',
  tgtcthue: 1000,
  tgtthue: 80,
  tgtttbso: 1080,
};

describe('portal-list-item.mapper', () => {
  it('đọc trạng thái, thiếu thì null, loại mặc định STANDARD', () => {
    expect(readPortalListStatus(raw)).toEqual({
      taxInvoiceStatus: 3,
      taxProcessStatus: 5,
      taxInvoiceType: 'STANDARD',
    });
    expect(
      readPortalListStatus({ __taxInvoiceType: undefined as any }),
    ).toEqual({
      taxInvoiceStatus: null,
      taxProcessStatus: null,
      taxInvoiceType: 'STANDARD',
    });
  });

  it('khóa định danh lấy MST bên bán với IN, bên mua với OUT', () => {
    expect(toPortalIdentity(raw, 'IN').counterpartyTaxCode).toBe('0101');
    expect(toPortalIdentity(raw, 'OUT').counterpartyTaxCode).toBe('0202');
    expect(toPortalIdentity(raw, 'IN').invoiceNo).toBe('1847');
    expect(
      toPortalIdentity({ ...raw, nmmst: undefined, mst: '0303' }, 'OUT')
        .counterpartyTaxCode,
    ).toBe('0303');
  });

  it('cột hóa đơn mới: tiền dạng chuỗi, nguồn PORTAL, externalId ký hiệu_số', () => {
    const row = mapPortalListItem(raw, 'IN');
    expect(row).toMatchObject({
      invoiceNo: '1847',
      serialNo: 'C26MSP',
      direction: 'IN',
      status: 'CONFIRMED',
      taxInvoiceStatus: 3,
      preVatAmount: '1000',
      vatAmount: '80',
      discountAmount: '0',
      totalAmount: '1080',
      source: 'PORTAL',
      externalId: 'C26MSP_1847',
    });
  });

  it('2 và 3 là thay thế/điều chỉnh', () => {
    expect([1, 2, 3, 4, null].map(isReplacementOrAdjustment)).toEqual([
      false,
      true,
      true,
      false,
      false,
    ]);
  });
});
