import {
  GARAGE_INVOICE_STOCK_HOOK,
  GarageInvoiceStockHookRegistrar,
} from './garage-invoice-stock-hook.registrar';

const build = (enabled: boolean, stale: string[] = []) => {
  const registry = { register: jest.fn() };
  const stock = {
    enabledFrom: jest.fn(() => (enabled ? new Date('2026-12-21') : null)),
    syncInvoices: jest.fn(),
    findStaleInvoiceIds: jest.fn(async () => stale),
  };
  const registrar = new GarageInvoiceStockHookRegistrar(
    registry as never,
    stock as never,
  );
  return { registrar, registry, stock };
};

describe('GarageInvoiceStockHookRegistrar', () => {
  it('đăng ký hook sau đồng bộ hóa đơn lúc khởi động', () => {
    const { registrar, registry } = build(true);
    registrar.onModuleInit();
    expect(registry.register).toHaveBeenCalledWith(
      GARAGE_INVOICE_STOCK_HOOK,
      expect.any(Function),
    );
  });

  it('chạy khớp kho hóa đơn cho hóa đơn của lượt', async () => {
    const { registrar, stock } = build(true);
    await registrar.run({ invoiceIds: ['a', 'b'] } as never);
    expect(stock.syncInvoices).toHaveBeenCalledWith(['a', 'b'], null);
  });

  it('chưa bật hoặc lượt không có hóa đơn: không làm gì', async () => {
    const off = build(false);
    await off.registrar.run({ invoiceIds: ['a'] } as never);
    expect(off.stock.syncInvoices).not.toHaveBeenCalled();
    const empty = build(true);
    await empty.registrar.run({ invoiceIds: [] } as never);
    expect(empty.stock.syncInvoices).not.toHaveBeenCalled();
  });

  it('kèm hóa đơn lệch sổ ngoài lượt (đã xóa, bị thay thế, mất dòng)', async () => {
    const { registrar, stock } = build(true, ['old']);
    await registrar.run({ invoiceIds: [] } as never);
    expect(stock.syncInvoices).toHaveBeenCalledWith(['old'], null);
  });
});
