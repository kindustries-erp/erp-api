import {
  invoiceSearchCondition,
  invoiceSearchTerms,
} from './invoice-search.sql';

describe('invoiceSearchTerms', () => {
  it('rỗng thì không tìm', () => {
    expect(invoiceSearchTerms('  ')).toEqual({ text: null, amount: null });
    expect(invoiceSearchTerms(undefined)).toEqual({ text: null, amount: null });
  });

  it('số có dấu phân cách được so với số tiền', () => {
    expect(invoiceSearchTerms(' 1.500.000 ')).toEqual({
      text: '%1.500.000%',
      amount: '%1500000%',
    });
    expect(invoiceSearchTerms('1,500,000').amount).toBe('%1500000%');
  });

  it('chữ hoặc số quá ngắn thì không so số tiền', () => {
    expect(invoiceSearchTerms('C26T-12').amount).toBeNull();
    expect(invoiceSearchTerms('12').amount).toBeNull();
  });

  it('escape ký tự đại diện', () => {
    expect(invoiceSearchTerms('a_b%').text).toBe('%a\\_b\\%%');
  });
});

describe('invoiceSearchCondition', () => {
  it('dùng placeholder, đủ trường và nhận biểu thức số bổ sung', () => {
    const sql = invoiceSearchCondition({ text: '$7', amount: '$8' }, ['(x)']);
    for (const part of [
      'i.serial_no',
      'i.invoice_no',
      'i.buyer_tax_code',
      'i.seller_name',
      'i.description',
      'i.total_amount',
      'trunc((x))::bigint::text LIKE $8::text',
      'ILIKE $7::text',
    ]) {
      expect(sql).toContain(part);
    }
  });
});
