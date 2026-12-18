import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import {
  ErpAction,
  ErpResource,
  type RbacAccessService,
} from '@/v2/core/platform/rbac';
import type { CashflowSourceAccessService } from '@/v2/modules/cashflow-vouchers-management/services/cashflow-source-access.service';

import type { ManagementVoucherLinkAdapter } from '@/v2/modules/cashflow-vouchers-management/adapters/management-voucher-link.adapter';
import { CashflowLinksFlowFinanceFacade } from './cashflow-links-flow-finance.facade';
import type { CashflowLinkSuggestionService } from './services/cashflow-link-suggestion.service';
import type { CashflowLinksFlowFinanceService } from './services/cashflow-links-flow-finance.service';
import type { InvoiceVoucherLinkQueryService } from './services/invoice-voucher-link-query.service';

const caller = { userId: 'u1', branchId: 'b1' };
const meta = {
  actorId: 'u1',
  idempotencyKey: 'k1',
  dryRun: false,
  note: 'n',
};
const row = (id: string, sourceType: 'BANK' | 'CASH') => ({ id, sourceType });

function setup(
  opts: {
    rows?: unknown[];
    canReadInvoices?: boolean;
    denySource?: boolean;
  } = {},
) {
  const flow = {
    linkInvoicesToVoucher: jest.fn().mockResolvedValue('linked'),
    linkVouchersToInvoice: jest.fn().mockResolvedValue('linked'),
    unlink: jest.fn().mockResolvedValue('unlinked'),
  };
  const suggestions = {
    voucherOrThrow: jest.fn().mockResolvedValue({ id: 'v1' }),
    suggest: jest.fn().mockResolvedValue({ items: [] }),
  };
  const vouchers = {
    readVouchers: jest.fn().mockResolvedValue(opts.rows ?? [row('v1', 'BANK')]),
  };
  const access = {
    allowedSources: jest.fn((_user: string, action: ErpAction) =>
      Promise.resolve(
        action === ErpAction.UPDATE ? ['BANK'] : ['BANK', 'CASH'],
      ),
    ),
    assertSource: jest.fn(() =>
      opts.denySource
        ? Promise.reject(new ForbiddenException())
        : Promise.resolve(),
    ),
  };
  const invoiceVouchers = {
    linked: jest.fn().mockResolvedValue([
      { voucherId: 'v1', sourceType: 'BANK' },
      { voucherId: 'v2', sourceType: 'CASH' },
    ]),
    candidates: jest.fn().mockResolvedValue([]),
  };
  const rbac = {
    hasAllPermissions: jest
      .fn()
      .mockResolvedValue(opts.canReadInvoices ?? true),
  };
  const facade = new CashflowLinksFlowFinanceFacade(
    { manager: {} } as unknown as DataSource,
    flow as unknown as CashflowLinksFlowFinanceService,
    suggestions as unknown as CashflowLinkSuggestionService,
    vouchers as unknown as ManagementVoucherLinkAdapter,
    access as unknown as CashflowSourceAccessService,
    rbac as unknown as RbacAccessService,
    invoiceVouchers as unknown as InvoiceVoucherLinkQueryService,
  );
  return { facade, flow, suggestions, vouchers, access, rbac, invoiceVouchers };
}

describe('CashflowLinksFlowFinanceFacade', () => {
  it('link: kiểm nguồn UPDATE + quyền xem HĐ, trả nguyên kết quả của lõi', async () => {
    const { facade, flow, access, rbac, vouchers } = setup();
    const dto = { invoiceIds: ['i1'], linkSource: 'SUGGESTION' as const };
    const out = await facade.linkInvoicesToVoucher(caller, 'v1', dto, meta);
    expect(vouchers.readVouchers).toHaveBeenCalledWith({}, ['v1'], 'b1');
    expect(access.assertSource).toHaveBeenCalledWith(
      'u1',
      'BANK',
      ErpAction.UPDATE,
    );
    expect(rbac.hasAllPermissions).toHaveBeenCalledWith('u1', [
      { resource: ErpResource.INVOICES, action: ErpAction.READ },
    ]);
    expect(flow.linkInvoicesToVoucher).toHaveBeenCalledWith(
      'v1',
      ['i1'],
      meta,
      {
        branchId: 'b1',
        source: 'SUGGESTION',
      },
    );
    expect(out).toBe('linked');
  });

  it('nhiều dòng tiền khác nguồn: kiểm mỗi nguồn một lần', async () => {
    const { facade, access } = setup({
      rows: [row('v1', 'BANK'), row('v2', 'CASH'), row('v3', 'BANK')],
    });
    await facade.linkVouchersToInvoice(
      caller,
      'i1',
      { voucherIds: ['v1', 'v2', 'v3', 'v1'] },
      meta,
    );
    expect(access.assertSource).toHaveBeenCalledTimes(2);
  });

  it('dòng tiền thiếu hoặc ngoài chi nhánh: 404 trước khi gọi flow', async () => {
    const { facade, flow } = setup({ rows: [] });
    await expect(
      facade.unlink(caller, 'v9', 'i1', meta),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(flow.unlink).not.toHaveBeenCalled();
  });

  it('không có quyền nguồn hoặc quyền xem HĐ: 403', async () => {
    const noSource = setup({ denySource: true });
    await expect(
      noSource.facade.linkInvoicesToVoucher(
        caller,
        'v1',
        { invoiceIds: ['i1'] },
        meta,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    const noInvoice = setup({ canReadInvoices: false });
    await expect(noInvoice.facade.suggest(caller, 'v1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(
      noInvoice.facade.suggest(caller, 'v1', 5, '123456'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(noInvoice.suggestions.suggest).not.toHaveBeenCalled();
  });

  it('gợi ý dùng quyền READ; gỡ link chuyển đúng chi nhánh', async () => {
    const { facade, flow, access, suggestions } = setup();
    await facade.suggest(caller, 'v1', 5);
    expect(access.assertSource).toHaveBeenCalledWith(
      'u1',
      'BANK',
      ErpAction.READ,
    );
    expect(suggestions.suggest).toHaveBeenCalledWith(
      { id: 'v1' },
      5,
      undefined,
    );
    await facade.unlink(caller, 'v1', 'i1', meta);
    expect(flow.unlink).toHaveBeenCalledWith('v1', 'i1', meta, {
      branchId: 'b1',
      source: 'MANUAL',
    });
  });

  it('liên kết phía hóa đơn: canUnlink theo quyền sửa, gợi ý chỉ nguồn được sửa', async () => {
    const { facade, invoiceVouchers } = setup();

    const links = await facade.invoiceLinks(caller, 'i1');
    await facade.voucherSuggestions(caller, 'i1', 5, 'abc');

    expect(links.items.map((i) => i.canUnlink)).toEqual([true, false]);
    expect(invoiceVouchers.candidates).toHaveBeenCalledWith(
      'i1',
      { sources: ['BANK'], branchId: 'b1' },
      'abc',
      5,
    );
  });

  it('không có quyền xem hóa đơn thì không đọc liên kết', async () => {
    const { facade, invoiceVouchers } = setup({ canReadInvoices: false });

    await expect(facade.invoiceLinks(caller, 'i1')).rejects.toThrow(
      ForbiddenException,
    );
    expect(invoiceVouchers.linked).not.toHaveBeenCalled();
  });
});
