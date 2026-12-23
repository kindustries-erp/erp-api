import {
  buildManualEinvoiceContent,
  manualEinvoiceCode,
} from './manual-einvoice.helper';

const line = { itemName: 'A', quantity: 1, unitPrice: 1000, taxRate: 8 };

describe('manual-einvoice.helper', () => {
  it('mã cố định theo form và ngày', () => {
    expect(
      manualEinvoiceCode('3f2b8c1a-0000-4000-8000-000000000001', '2026-12-22'),
    ).toBe('HDN-261222-3F2B8C');
  });

  it('có MST thì xuất cho đơn vị và bắt buộc địa chỉ', () => {
    expect(() =>
      buildManualEinvoiceContent({
        buyer: { name: 'Cty', taxCode: '0100110768' },
        lines: [line],
      }),
    ).toThrow('phải nhập địa chỉ');
  });

  it('không MST thì là cá nhân, giữ CCCD', () => {
    const c = buildManualEinvoiceContent({
      buyer: { name: ' Nguyễn A ', idNumber: '079123456789' },
      lines: [line],
    });
    expect(c.buyer).toMatchObject({
      buyerName: 'Nguyễn A',
      buyerLegalName: null,
      buyerIdNo: '079123456789',
    });
  });

  it('làm tròn đồng; không chịu thuế khác thuế 0%', () => {
    const c = buildManualEinvoiceContent({
      buyer: { name: 'A' },
      lines: [
        { ...line, quantity: 1.5, unitPrice: 333.33 },
        { ...line, taxRate: null },
        { ...line, taxRate: 0 },
      ],
    });
    expect(
      c.lines.map((l) => [l.amountBeforeTax, l.amountWithTax, l.taxRate]),
    ).toEqual([
      [500, 540, 8],
      [1000, 1000, null],
      [1000, 1000, 0],
    ]);
  });

  it('thành tiền dưới 1 đồng thì báo lỗi', () => {
    expect(() =>
      buildManualEinvoiceContent({
        buyer: { name: 'A' },
        lines: [{ ...line, unitPrice: 0.1 }],
      }),
    ).toThrow('dưới 1 đồng');
  });
});
