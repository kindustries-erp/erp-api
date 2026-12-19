import {
  buildInvoiceRelations,
  type InvoiceRelationRow,
} from './invoice-relation.helper';

const row = (over: Partial<InvoiceRelationRow>): InvoiceRelationRow => ({
  id: 'o',
  direction: 'OUT',
  invoiceNo: '1474',
  serialNo: 'C26TGA',
  sellerTaxCode: '0318',
  invoiceDate: '2026-08-01',
  totalAmount: '1000',
  taxInvoiceStatus: 5,
  relatedInvoiceNo: null,
  relatedSerialNo: null,
  ...over,
});
const original = row({});
const adjust = (over: Partial<InvoiceRelationRow> = {}) =>
  row({
    id: 'a1',
    invoiceNo: '1830',
    totalAmount: '-100',
    taxInvoiceStatus: 3,
    relatedInvoiceNo: '01474',
    relatedSerialNo: '1C26TGA',
    ...over,
  });

describe('buildInvoiceRelations', () => {
  it('liên kết hai chiều và cộng nhiều lần điều chỉnh còn hiệu lực', () => {
    const a1 = adjust();
    const a2 = adjust({ id: 'a2', invoiceNo: '1900', totalAmount: '-50' });
    const a3 = adjust({
      id: 'a3',
      invoiceNo: '1901',
      totalAmount: '-999',
      taxInvoiceStatus: 6,
    });
    const rows = [original, a1, a2, a3];
    const map = buildInvoiceRelations(rows, rows);
    expect(map.get('o')?.relations.map((r) => [r.role, r.id])).toEqual([
      ['ADJUSTED_BY', 'a1'],
      ['ADJUSTED_BY', 'a2'],
      ['ADJUSTED_BY', 'a3'],
    ]);
    expect(map.get('o')?.adjustedTotalAmount).toBe(850);
    expect(map.get('a1')?.relations).toEqual([
      expect.objectContaining({ role: 'ADJUSTS', id: 'o' }),
    ]);
    expect(map.get('a1')?.adjustedTotalAmount).toBeUndefined();
  });

  it('thay thế: không có số còn lại sau điều chỉnh', () => {
    const replaced = row({ taxInvoiceStatus: 4 });
    const by = adjust({ taxInvoiceStatus: 5, totalAmount: '900' });
    const map = buildInvoiceRelations([replaced, by], [replaced, by]);
    expect(map.get('o')).toEqual({
      relations: [expect.objectContaining({ role: 'REPLACED_BY', id: 'a1' })],
      adjustedTotalAmount: undefined,
    });
    expect(map.get('a1')?.relations[0].role).toBe('REPLACES');
  });

  it('gốc chưa có trong hệ thống: giữ số và ký hiệu, không có id', () => {
    const a1 = adjust();
    expect(buildInvoiceRelations([a1], [a1]).get('a1')?.relations).toEqual([
      { role: 'ADJUSTS', invoiceNo: '01474', serialNo: '1C26TGA' },
    ]);
  });

  it('cùng số nhưng khác ký hiệu hoặc khác người bán thì không ghép', () => {
    const otherSerial = adjust({ relatedSerialNo: 'C25TGA' });
    const otherSeller = adjust({ id: 'a2', sellerTaxCode: '0999' });
    const map = buildInvoiceRelations(
      [original],
      [original, otherSerial, otherSeller],
    );
    expect(map.size).toBe(0);
  });
});
