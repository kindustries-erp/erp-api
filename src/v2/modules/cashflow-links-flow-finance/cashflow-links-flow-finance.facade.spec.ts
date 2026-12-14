import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import {
  ErpAction,
  ErpResource,
  type RbacAccessService,
} from '@/v2/core/rbac-core';
import type { CashflowSourceAccessService } from '@/v2/modules/cashflow-vouchers-management/services/cashflow-source-access.service';

import type { ManagementVoucherLinkAdapter } from './adapters/management-voucher-link.adapter';
import { CashflowLinksFlowFinanceFacade } from './cashflow-links-flow-finance.facade';
import type { CashflowLinkSuggestionService } from './services/cashflow-link-suggestion.service';
import type { CashflowLinksFlowFinanceService } from './services/cashflow-links-flow-finance.service';

const caller = { userId: 'u1', branchId: 'b1' };
const row = (id: string, sourceType: 'BANK' | 'CASH') => ({ id, sourceType });

function setup(
  opts: {
    rows?: unknown[];
    canReadInvoices?: boolean;
    denySource?: boolean;
  } = {},
) {
  const flow = {
    linkInvoicesToVoucher: jest.fn().mockResolvedValue({
      linked: [{ voucherId: 'v1', targetId: 'i1' }],
      skipped: [],
    }),
    linkVouchersToInvoice: jest
      .fn()
      .mockResolvedValue({ linked: [], skipped: [] }),
    unlink: jest.fn().mockResolvedValue({ voucherId: 'v1', targetId: 'i1' }),
  };
  const suggestions = {
    voucherOrThrow: jest.fn().mockResolvedValue({ id: 'v1' }),
    suggest: jest.fn().mockResolvedValue({ items: [] }),
  };
  const vouchers = {
    readVouchers: jest.fn().mockResolvedValue(opts.rows ?? [row('v1', 'BANK')]),
  };
  const access = {
    assertSource: jest.fn(() =>
      opts.denySource
        ? Promise.reject(new ForbiddenException())
        : Promise.resolve(),
    ),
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
  );
  return { facade, flow, suggestions, vouchers, access, rbac };
}

describe('CashflowLinksFlowFinanceFacade', () => {
  it('link: kiểm nguồn UPDATE + quyền xem HĐ, trả số lượng', async () => {
    const { facade, flow, access, rbac, vouchers } = setup();
    const out = await facade.linkInvoicesToVoucher(caller, 'v1', {
      invoiceIds: ['i1'],
      note: 'n',
      linkSource: 'SUGGESTION',
    });
    expect(vouchers.readVouchers).toHaveBeenCalledWith({}, ['v1'], 'b1');
    expect(access.assertSource).toHaveBeenCalledWith(
      'u1',
      'BANK',
      ErpAction.UPDATE,
    );
    expect(rbac.hasAllPermissions).toHaveBeenCalledWith('u1', [
      { resource: ErpResource.INVOICES, action: ErpAction.READ },
    ]);
    expect(flow.linkInvoicesToVoucher).toHaveBeenCalledWith('v1', ['i1'], {
      actorId: 'u1',
      branchId: 'b1',
      note: 'n',
      source: 'SUGGESTION',
    });
    expect(out).toMatchObject({ linkedCount: 1, skippedCount: 0 });
  });

  it('nhiều dòng tiền khác nguồn: kiểm mỗi nguồn một lần', async () => {
    const { facade, access } = setup({
      rows: [row('v1', 'BANK'), row('v2', 'CASH'), row('v3', 'BANK')],
    });
    await facade.linkVouchersToInvoice(caller, 'i1', {
      voucherIds: ['v1', 'v2', 'v3', 'v1'],
    });
    expect(access.assertSource).toHaveBeenCalledTimes(2);
  });

  it('dòng tiền thiếu hoặc ngoài chi nhánh: 404 trước khi gọi flow', async () => {
    const { facade, flow } = setup({ rows: [] });
    await expect(facade.unlink(caller, 'v9', 'i1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(flow.unlink).not.toHaveBeenCalled();
  });

  it('không có quyền nguồn hoặc quyền xem HĐ: 403', async () => {
    const noSource = setup({ denySource: true });
    await expect(
      noSource.facade.linkInvoicesToVoucher(caller, 'v1', {
        invoiceIds: ['i1'],
      }),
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

  it('gợi ý dùng quyền READ; gỡ link trả unlinked', async () => {
    const { facade, access, suggestions } = setup();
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
    await expect(facade.unlink(caller, 'v1', 'i1')).resolves.toEqual({
      voucherId: 'v1',
      targetId: 'i1',
      unlinked: true,
    });
  });
});
