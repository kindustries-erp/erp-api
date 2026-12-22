import {
  readLineOrigin,
  resolveInvoiceLineAmounts,
  toLineOriginExtra,
} from './resolve-invoice-line-amounts.helper';

const base = {
  quantity: 2,
  unitPrice: 50_000,
  preVatAmount: 100_000,
  vatRate: 0.08,
};

describe('resolveInvoiceLineAmounts', () => {
  it('lấy nguyên số của nguồn, kể cả khi khác số tự tính', () => {
    const line = resolveInvoiceLineAmounts({
      ...base,
      vatAmount: 7_999,
      totalAmount: 107_999,
    });
    expect(line).toMatchObject({ vatAmount: 7_999, totalAmount: 107_999 });
    expect(line.computedFields).toEqual([]);
  });

  it('thiếu thẻ chuẩn thì đọc TTKhac, không phân biệt hoa thường', () => {
    const line = resolveInvoiceLineAmounts({
      ...base,
      extras: { 'Hilo-TienThue': '8001', 'Hilo-TongTien': '108,001' },
    });
    expect(line).toMatchObject({ vatAmount: 8_001, totalAmount: 108_001 });
    expect(line.computedFields).toEqual([]);
  });

  it('`Amount` là tiền trước thuế thì không nhận làm thành tiền', () => {
    const line = resolveInvoiceLineAmounts({
      ...base,
      extras: { VATAmount: '8000', Amount: '100000' },
    });
    expect(line.totalAmount).toBe(108_000);
    expect(line.computedFields).toEqual(['totalAmount']);
  });

  it('không có số gốc thì tính và đánh dấu', () => {
    const line = resolveInvoiceLineAmounts({ ...base, vatRate: 8 });
    expect(line).toMatchObject({ vatAmount: 8_000, totalAmount: 108_000 });
    expect(line.computedFields).toEqual(['vatAmount', 'totalAmount']);
  });

  it('nguồn ghi 0 trong khi dòng có thuế suất thì coi là thiếu', () => {
    const line = resolveInvoiceLineAmounts({
      ...base,
      unitPrice: 0,
      extras: { VATAmount: '0', Amount: '100000' },
    });
    expect(line).toMatchObject({
      unitPrice: 50_000,
      vatAmount: 8_000,
      totalAmount: 108_000,
    });
    expect(line.computedFields).toEqual([
      'unitPrice',
      'vatAmount',
      'totalAmount',
    ]);
  });

  it('thuế 0 ở dòng thuế suất 0% là số gốc', () => {
    const line = resolveInvoiceLineAmounts({
      ...base,
      vatRate: 0,
      vatAmount: 0,
      totalAmount: 100_000,
    });
    expect(line.vatAmount).toBe(0);
    expect(line.computedFields).toEqual([]);
  });

  it('chiết khấu đã trừ trong tiền trước thuế thì không trừ lần nữa', () => {
    const line = resolveInvoiceLineAmounts({
      ...base,
      preVatAmount: 90_000,
      discountAmount: 10_000,
    });
    expect(line).toMatchObject({ vatAmount: 7_200, totalAmount: 97_200 });
  });

  it('tiền trước thuế còn nguyên giá thì trừ chiết khấu khi tính', () => {
    const line = resolveInvoiceLineAmounts({ ...base, discountAmount: 10_000 });
    expect(line).toMatchObject({
      preVatAmount: 100_000,
      vatAmount: 7_200,
      totalAmount: 97_200,
    });
  });

  it('thiếu đơn giá thì tính từ tiền trước thuế', () => {
    const line = resolveInvoiceLineAmounts({ ...base, unitPrice: null });
    expect(line.unitPrice).toBe(50_000);
    expect(line.computedFields).toContain('unitPrice');
  });

  it('dòng ghi chú không có số nào bị coi là tự tính', () => {
    const line = resolveInvoiceLineAmounts({ kindCode: 4, vatRate: 0.08 });
    expect(line).toMatchObject({ unitPrice: null, totalAmount: 0 });
    expect(line.computedFields).toEqual([]);
    expect(line.lineKind).toBe('NOTE');
  });

  it('giữ nhãn thuế suất chữ, bỏ nhãn số', () => {
    const rateLabel = (vatRateText: string) =>
      resolveInvoiceLineAmounts({ vatRateText }).vatRateLabel;
    expect(rateLabel('KKKNT')).toBe('KKKNT');
    expect(rateLabel('8%')).toBeUndefined();
  });

  it('lưu và đọc lại nguồn số liệu; dòng cũ trả null', () => {
    const line = resolveInvoiceLineAmounts({ ...base, kindCode: '3' });
    expect(readLineOrigin(toLineOriginExtra(line))).toEqual({
      computedFields: ['vatAmount', 'totalAmount'],
      lineKind: 'DISCOUNT',
      vatRateLabel: undefined,
    });
    expect(readLineOrigin({})).toBeNull();
    expect(readLineOrigin(null)).toBeNull();
  });
});
