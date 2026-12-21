import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { InvoiceItemLinkController } from './invoice-item-link.controller';
import { InvoiceLedgerController } from './invoice-ledger.controller';

const permissionOf = (target: object, method: string) =>
  Reflect.getMetadata(
    RBAC_PERMISSIONS_KEY,
    (target as Record<string, unknown>)[method] as object,
  );

describe('Controller kho hóa đơn garage', () => {
  const service = {
    listBalances: jest.fn(),
    stats: jest.fn(),
    columnOptions: jest.fn(),
    listTransactions: jest.fn(),
    listLinks: jest.fn(),
    setLink: jest.fn(),
    rescan: jest.fn(),
  };
  const ledger = new InvoiceLedgerController(service as never);
  const links = new InvoiceItemLinkController(service as never);
  const req = { user: { sub: 'u1' } };

  it('route theo tên module, không alias v1', () => {
    expect(Reflect.getMetadata('path', InvoiceLedgerController)).toBe(
      'api/v2/inventory-movements-garage-invoice-ledger',
    );
    expect(Reflect.getMetadata('path', InvoiceItemLinkController)).toBe(
      'api/v2/inventory-movements-garage-invoice-ledger/links',
    );
  });

  it('endpoint đọc cần quyền read, ghép tay và quét lại cần update của garage_invoice_stock', () => {
    for (const method of [
      'balances',
      'stats',
      'columnOptions',
      'transactions',
    ]) {
      expect(permissionOf(InvoiceLedgerController.prototype, method)).toEqual([
        { resource: 'garage_invoice_stock', action: 'read' },
      ]);
    }
    expect(permissionOf(InvoiceItemLinkController.prototype, 'list')).toEqual([
      { resource: 'garage_invoice_stock', action: 'read' },
    ]);
    for (const method of ['update', 'rescan']) {
      expect(permissionOf(InvoiceItemLinkController.prototype, method)).toEqual(
        [{ resource: 'garage_invoice_stock', action: 'update' }],
      );
    }
  });

  it('chuyển tiếp sang service kèm người thao tác', async () => {
    await ledger.balances({} as never);
    await ledger.transactions({ itemCode: 'PT-1' } as never);
    await links.list({ status: 'PENDING' });
    await links.update('ii1', { itemCode: 'PT-1' }, req);
    await links.rescan({ dateFrom: '2026-12-01', dateTo: '2026-12-31' }, req);
    expect(service.listBalances).toHaveBeenCalled();
    expect(service.listTransactions).toHaveBeenCalledWith({ itemCode: 'PT-1' });
    expect(service.listLinks).toHaveBeenCalledWith({ status: 'PENDING' });
    expect(service.setLink).toHaveBeenCalledWith(
      'ii1',
      { itemCode: 'PT-1' },
      'u1',
    );
    expect(service.rescan).toHaveBeenCalledWith(
      { dateFrom: '2026-12-01', dateTo: '2026-12-31' },
      'u1',
    );
  });
});
