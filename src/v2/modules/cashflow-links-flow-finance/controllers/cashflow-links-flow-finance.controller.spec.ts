import type { CashflowLinksFlowFinanceFacade } from '../cashflow-links-flow-finance.facade';
import { CashflowLinksFlowFinanceController } from './cashflow-links-flow-finance.controller';

describe('CashflowLinksFlowFinanceController', () => {
  const facade = {
    suggest: jest.fn().mockResolvedValue('s'),
    linkInvoicesToVoucher: jest.fn().mockResolvedValue('a'),
    linkVouchersToInvoice: jest.fn().mockResolvedValue('b'),
    unlink: jest.fn().mockResolvedValue('c'),
  };
  const controller = new CashflowLinksFlowFinanceController(
    facade as unknown as CashflowLinksFlowFinanceFacade,
  );
  const req = { user: { sub: 'u1' } };
  const meta = {
    actorId: 'u1',
    idempotencyKey: 'k1',
    dryRun: false,
    note: null,
  };
  const caller = { userId: 'u1', branchId: 'b1' };

  it('chuyển tiếp caller (user + chi nhánh header) và tham số xuống facade', async () => {
    await expect(
      controller.suggest('v1', { limit: 3 }, req, 'b1'),
    ).resolves.toBe('s');
    expect(facade.suggest).toHaveBeenCalledWith(caller, 'v1', 3, undefined);

    const dto = { invoiceIds: ['i1'] };
    await expect(
      controller.linkInvoices('v1', dto, 'k1', req, 'b1'),
    ).resolves.toBe('a');
    expect(facade.linkInvoicesToVoucher).toHaveBeenCalledWith(
      caller,
      'v1',
      dto,
      meta,
    );

    const dto2 = { voucherIds: ['v1'] };
    await expect(
      controller.linkVouchers('i1', dto2, 'k1', req, 'b1'),
    ).resolves.toBe('b');
    expect(facade.linkVouchersToInvoice).toHaveBeenCalledWith(
      caller,
      'i1',
      dto2,
      meta,
    );

    await expect(
      controller.unlink('v1', 'i1', { note: ' nhầm ' }, 'k1', {}, undefined),
    ).resolves.toBe('c');
    expect(facade.unlink).toHaveBeenCalledWith(
      { userId: '', branchId: undefined },
      'v1',
      'i1',
      { ...meta, actorId: null, note: 'nhầm' },
    );
  });
});
