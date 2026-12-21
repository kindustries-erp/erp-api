import { readReconciliationRows } from './reconciliation-finance-rows.helper';

const snapshot = {
  rows: [{ key: 1, entityId: 'v1', linkId: null, amount: null, fields: {} }],
  entities: {
    v1: {
      id: 'v1',
      direction: 'IN',
      locked: { code: 'BNK-1', description: 'CK', moneyIn: 1000 },
      texts: {
        partnerId: '',
        classification: '',
        purpose: '',
        branchIds: '',
        note: '',
      },
    },
  },
  invoices: { 'C-2': { id: 'i2', direction: 'OUT' } },
  partners: {},
  branches: {},
} as never;

const read = (cells: object, typed = new Map<string, string>()) =>
  readReconciliationRows({
    parsed: [{ rowNumber: 2, cells: { code: 'BNK-1', rowKey: 1, ...cells } }],
    snapshot,
    typedInvoices: typed,
  });

describe('readReconciliationRows', () => {
  it.each([
    ['mã lạ', { code: 'X' }, 'không có trong file'],
    ['sửa cột khóa chữ', { description: 'khác' }, 'bị sửa'],
    ['sửa cột khóa số', { moneyIn: 999 }, 'bị sửa'],
    ['đối tác lạ', { partner: 'Ai đó' }, 'không có trong danh sách'],
    ['hóa đơn sai chiều', { invoice: 'C-2' }, 'Không tìm thấy hóa đơn'],
    ['số tiền sai', { amount: 'abc' }, 'không phải số'],
  ])('%s thì báo lỗi theo dòng', (_, cells, message) => {
    const result = read(cells);
    expect(result.rows).toEqual([]);
    expect(result.errors[0]).toMatchObject({ rowNumber: 2 });
    expect(result.errors[0].message).toContain(message);
  });

  it('nhận hóa đơn gõ tay đúng chiều và dòng chèn thêm', () => {
    const result = read(
      { rowKey: undefined, invoice: 'C-9', amount: 50 },
      new Map([['IN|C-9', 'i9']]),
    );
    expect(result.rows[0]).toMatchObject({
      key: null,
      linkId: 'i9',
      amount: 50,
    });
  });
});
