import {
  type StockTransferHeaderRow,
  toStockTransferSource,
} from './stock-transfer-posting.adapter';

const header = {
  id: 't1',
  document_no: 'GST-1',
  entry_date: '2026-12-25',
  partner_name: 'Phổ Quang · Kho chính → Đào Trí · Kho chính',
  branch_id: 'b1',
  to_branch_id: 'b2',
} as StockTransferHeaderRow;
const row = (isIn: boolean, branch: string, flag: number, amount: number) =>
  ({
    is_in: isIn,
    branch_id: branch,
    invoice_flag: flag,
    amount,
    item_code: 'A',
    inventory_account_id: 'acc156',
  }) as never;

describe('toStockTransferSource', () => {
  it('Nợ hàng tồn bên nhận, Có hàng tồn bên gửi, từng ngăn riêng, dòng giữ chi nhánh', () => {
    const source = toStockTransferSource(
      header,
      [
        row(false, 'b1', 0, 100),
        row(false, 'b1', 1, 260),
        row(true, 'b2', 0, 100),
        row(true, 'b2', 1, 260),
      ],
      'acc1388',
    );
    expect(source).toMatchObject({
      sourceType: 'STOCK_TRANSFER',
      branchIds: ['b1', 'b2'],
      linesCarryBranch: true,
      bookTransferAccountId: 'acc1388',
    });
    const lines = source?.lines ?? [];
    expect(lines).toHaveLength(4);
    expect(lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          side: 'DEBIT',
          branchId: 'b2',
          invoiceFlag: 1,
        }),
        expect.objectContaining({
          side: 'CREDIT',
          branchId: 'b1',
          invoiceFlag: 1,
        }),
      ]),
    );
  });

  it('không có dòng sổ kho thì không có nguồn', () => {
    expect(toStockTransferSource(header, [], null)).toBeNull();
  });
});
