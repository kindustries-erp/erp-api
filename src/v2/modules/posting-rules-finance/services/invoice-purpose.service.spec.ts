import type { DataSource } from 'typeorm';
import {
  InvoicePurposeService,
  isInvoicePurposeFor,
} from './invoice-purpose.service';
import type { PostingSuggestionBookService } from './posting-suggestion-book.service';

const rule = (debitAccountId: string, creditAccountId: string) => ({
  debitAccountId,
  creditAccountId,
  vatAccountId: null,
});

describe('InvoicePurposeService', () => {
  const list = () =>
    new InvoicePurposeService(
      {
        query: () =>
          Promise.resolve([
            { id: '1', code: 'VF_PARTS', name: 'Phụ tùng', isActive: true },
            { id: '2', code: 'SALE_SERVICE', name: 'Dịch vụ', isActive: true },
            { id: '3', code: 'NEW', name: 'Chưa khai', isActive: true },
          ]),
      } as unknown as DataSource,
      {
        load: () =>
          Promise.resolve({
            rules: new Map([
              ['IN|VF_PARTS', rule('a1561', 'a331')],
              ['OUT|SALE_SERVICE', rule('a131', 'a5113')],
            ]),
            accounts: new Map(
              ['1561', '331', '131', '5113'].map((code) => [
                `a${code}`,
                { id: `a${code}`, code, name: `TK ${code}` },
              ]),
            ),
          }),
      } as unknown as PostingSuggestionBookService,
    ).list();

  it('hóa đơn mua lấy tài khoản Nợ, hóa đơn bán lấy tài khoản Có', async () => {
    const [parts, service] = await list();
    expect(parts.accounts).toEqual([
      {
        direction: 'IN',
        accountCode: '1561',
        accountName: 'TK 1561',
        group: 'GOODS',
      },
    ]);
    expect(service.accounts[0]).toMatchObject({
      direction: 'OUT',
      accountCode: '5113',
      group: 'REVENUE',
    });
  });

  it('mục chỉ có quy tắc bán không dùng cho hóa đơn mua; mục chưa khai dùng mọi chiều', async () => {
    const [, service, fresh] = await list();
    expect(isInvoicePurposeFor(service, 'IN')).toBe(false);
    expect(isInvoicePurposeFor(service, 'OUT')).toBe(true);
    expect(isInvoicePurposeFor(fresh, 'IN')).toBe(true);
  });
});
