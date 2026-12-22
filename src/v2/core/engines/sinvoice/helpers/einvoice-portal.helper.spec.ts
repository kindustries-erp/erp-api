import {
  einvoiceDraftEditUrl,
  einvoiceDraftPortalUrl,
  vnDateOf,
} from './einvoice-portal.helper';

const open = (createdAt: string, buyerTaxCode: string | null = '1001073323') =>
  new URL(
    einvoiceDraftPortalUrl({
      createdAt: new Date(createdAt),
      supplierTaxCode: '0100109106-509',
      buyerTaxCode,
    }),
  );

it('einvoiceDraftEditUrl mở thẳng màn hình sửa nháp', () => {
  expect(einvoiceDraftEditUrl('1037317291')).toBe(
    'https://vinvoice.viettel.vn/invoice-management/1037317291/invoice-draft-update',
  );
});

it('vnDateOf tính ngày theo giờ Việt Nam', () => {
  expect(vnDateOf(new Date('2026-12-22T16:59:59.000Z'))).toBe('2026-12-22');
  expect(vnDateOf(new Date('2026-12-22T17:00:00.000Z'))).toBe('2026-12-23');
});

describe('einvoiceDraftPortalUrl', () => {
  it('lọc theo ngày tạo giờ Việt Nam, MST bán, MST mua', () => {
    const url = open('2026-12-22T04:00:00.000Z');
    expect(url.origin + url.pathname).toBe(
      'https://vinvoice.viettel.vn/invoice-management/invoice-draft',
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      page: '1',
      size: '10',
      sort: 'id,desc',
      'createdDate.greaterThanOrEqual': '2026-12-21T17:00:00.000Z',
      'createdDate.lessThanOrEqual': '2026-12-22T16:59:59.000Z',
      'invoiceStatus.equals': '0',
      'taxCode.equals': '0100109106-509',
      'buyerTaxCode.equals': '1001073323',
      'invoiceTypeId.notEquals': '52',
    });
  });

  it('sau 17:00 UTC là ngày hôm sau ở Việt Nam', () => {
    expect(
      open('2026-12-22T17:00:00.000Z').searchParams.get(
        'createdDate.greaterThanOrEqual',
      ),
    ).toBe('2026-12-22T17:00:00.000Z');
  });

  it('người mua không có MST: không lọc theo MST mua', () => {
    const url = open('2026-12-22T04:00:00.000Z', null);
    expect(url.searchParams.has('buyerTaxCode.equals')).toBe(false);
  });
});
