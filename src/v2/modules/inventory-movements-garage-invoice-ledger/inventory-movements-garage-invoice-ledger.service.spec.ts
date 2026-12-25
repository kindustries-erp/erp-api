import { StockLedgerQueryService } from '@/v2/core/flows/inventory-movements';
import { InventoryMovementsGarageInvoiceLedgerService } from './inventory-movements-garage-invoice-ledger.service';

function build(rows: unknown[] = []) {
  const dataSource = { query: jest.fn(async () => rows) };
  const links = { list: jest.fn(async () => ({ items: [] })) };
  const stock = { rescan: jest.fn(async () => ({})) };
  const commands = { setLink: jest.fn() };
  const offsets = {
    candidates: jest.fn(async () => ({ items: [] })),
    byReceipt: jest.fn(async () => ({ items: [] })),
  };
  const service = new InventoryMovementsGarageInvoiceLedgerService(
    dataSource as never,
    links as never,
    stock as never,
    offsets as never,
    commands as never,
  );
  return { service, dataSource, links, stock, offsets, commands };
}

describe('InventoryMovementsGarageInvoiceLedgerService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('balances: kèm tồn kho thật của cùng mã, mã chưa có tồn thật thì 0', async () => {
    jest
      .spyOn(StockLedgerQueryService.prototype, 'listBalances')
      .mockResolvedValue({
        items: [
          { itemCode: 'PT-1', qtyOnHand: 5 },
          { itemCode: 'PT-2', qtyOnHand: 0 },
        ],
        pagination: { total: 2 },
      } as never);
    const { service, dataSource } = build([{ itemCode: 'PT-1', qty: '3.000' }]);
    dataSource.query.mockResolvedValueOnce([{ itemCode: 'PT-2' }]);
    const result = await service.listBalances({} as never);
    expect(dataSource.query).toHaveBeenCalledWith(expect.any(String), [
      'GARAGE',
      ['PT-1', 'PT-2'],
    ]);
    expect(result.items).toEqual([
      {
        itemCode: 'PT-1',
        qtyOnHand: 5,
        realQtyOnHand: 3,
        isInvoiceOnly: false,
      },
      { itemCode: 'PT-2', qtyOnHand: 0, realQtyOnHand: 0, isInvoiceOnly: true },
    ]);
    expect(result.pagination).toEqual({ total: 2 });
  });

  it('balances: trang rỗng thì không đọc kho thật', async () => {
    jest
      .spyOn(StockLedgerQueryService.prototype, 'listBalances')
      .mockResolvedValue({ items: [] } as never);
    const { service, dataSource } = build();
    await service.listBalances({} as never);
    expect(dataSource.query).not.toHaveBeenCalled();
  });

  it('transactions: số chứng từ là số hóa đơn của dòng đã ghi sổ', async () => {
    jest
      .spyOn(StockLedgerQueryService.prototype, 'listTransactions')
      .mockResolvedValue({
        items: [
          { documentType: 'GARAGE_INVOICE_LINE', documentId: 'p1' },
          { documentType: 'GARAGE_INVOICE_LINE', documentId: 'p-cu' },
        ],
      } as never);
    const { service } = build([{ postingId: 'p1', invoiceNo: '0000123' }]);
    const result = await service.listTransactions({
      itemCode: 'PT-1',
    } as never);
    expect(result.items[0]).toMatchObject({ documentNo: '0000123' });
    expect(result.items[1]).not.toHaveProperty('documentNo');
  });

  it('links, setLink, rescan chuyển tiếp kèm người thao tác', async () => {
    const { service, links, stock, commands } = build();
    await service.listLinks({ status: 'PENDING' });
    expect(links.list).toHaveBeenCalledWith({ status: 'PENDING' });
    expect(await service.setLink('ii1', { itemCode: 'PT-1' }, 'u1')).toEqual({
      message: 'Đã cập nhật ghép dòng hóa đơn',
    });
    expect(commands.setLink).toHaveBeenCalledWith(
      'ii1',
      { itemCode: 'PT-1' },
      'u1',
    );
    await service.rescan(
      { dateFrom: '2026-12-01', dateTo: '2026-12-31' },
      'u1',
    );
    expect(stock.rescan).toHaveBeenCalledWith('2026-12-01', '2026-12-31', 'u1');
  });

  it('gợi ý bù và liên kết theo phiếu nhập chuyển tiếp sang service bù', async () => {
    const { service, offsets } = build();
    await service.offsetCandidates('ii1', 'PT-1');
    expect(offsets.candidates).toHaveBeenCalledWith('ii1', 'PT-1');
    await service.receiptOffsets('r1');
    expect(offsets.byReceipt).toHaveBeenCalledWith('r1');
  });
});
