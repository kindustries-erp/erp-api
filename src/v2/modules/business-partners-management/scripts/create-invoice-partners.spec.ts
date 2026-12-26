import { createInvoicePartners } from './create-invoice-partners';

const row = (over: object) => ({
  direction: 'IN',
  taxCode: '0301',
  name: 'NCC A',
  address: null,
  invoiceCount: 1,
  ...over,
});

const clientWith = (rows: object[], taxCodes: string[]) => {
  const inserts: unknown[][] = [];
  const query = jest.fn((sql: string, params: unknown[] = []) => {
    let found: object[] = [];
    if (sql.includes('INSERT INTO')) inserts.push(params);
    else if (sql.includes('finance_invoices')) found = rows;
    else if (sql.includes('SELECT tax_code'))
      found = taxCodes.map((tax_code) => ({ tax_code }));
    else found = [{ code: params[1] === 'VENDOR' ? 'NCC-007' : 'KH-009' }];
    return Promise.resolve({ rows: found, rowCount: found.length });
  });
  return { client: { query }, inserts };
};

describe('createInvoicePartners', () => {
  it('mỗi MST còn thiếu tạo một đối tác, mã nối tiếp theo loại', async () => {
    const { client, inserts } = clientWith(
      [
        row({ taxCode: '0301', name: 'NCC A' }),
        row({ taxCode: '0302', name: 'NCC B' }),
        row({ taxCode: '0303', name: 'Khách C', direction: 'OUT' }),
      ],
      [],
    );
    await expect(createInvoicePartners(client)).resolves.toBe(3);
    expect(inserts.map((params) => params.slice(0, 4))).toEqual([
      ['NCC-008', 'NCC A', 'VENDOR', '0301'],
      ['NCC-009', 'NCC B', 'VENDOR', '0302'],
      ['KH-010', 'Khách C', 'CUSTOMER', '0303'],
    ]);
  });

  it('MST đã có đối tác thì bỏ qua, chạy lại không tạo thêm', async () => {
    const { client, inserts } = clientWith([row({})], [' 0301 ']);
    await expect(createInvoicePartners(client)).resolves.toBe(0);
    expect(inserts).toEqual([]);
  });
});
