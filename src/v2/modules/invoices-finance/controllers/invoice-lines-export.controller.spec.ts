import { BadRequestException } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';

import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import { FinanceInvoicesModule } from '../invoices-finance.module';
import { FinanceInvoiceController } from './finance-invoice.controller';
import { InvoiceLinesExportController } from './invoice-lines-export.controller';

describe('InvoiceLinesExportController', () => {
  const jobs = {
    start: jest.fn(() => ({ jobId: 'j' })),
    runner: { listHistoryForUser: jest.fn() },
  };
  const ctrl = new InvoiceLinesExportController(jobs as any);
  const req = { user: { sub: 'u1' } };

  it('mọi route cần quyền đọc hóa đơn', () => {
    const read = { resource: ErpResource.INVOICES, action: ErpAction.READ };
    for (const handler of [
      ctrl.start,
      ctrl.history,
      ctrl.progress,
      ctrl.download,
    ]) {
      expect(Reflect.getMetadata(RBAC_PERMISSIONS_KEY, handler)).toEqual([
        read,
      ]);
    }
  });

  it('gắn job với người đang đăng nhập', () => {
    ctrl.start({ direction: 'OUT' }, req, 'b-dt');
    expect(jobs.start).toHaveBeenCalledWith({ direction: 'OUT' }, 'u1', 'b-dt');
    ctrl.history(req, '2', '5');
    expect(jobs.runner.listHistoryForUser).toHaveBeenCalledWith('u1', 2, 5);
    expect(() => ctrl.start({}, {}, undefined)).toThrow(BadRequestException);
  });

  it('đăng ký trước `invoices/:id`', () => {
    const controllers: unknown[] = Reflect.getMetadata(
      MODULE_METADATA.CONTROLLERS,
      FinanceInvoicesModule,
    );
    const index = controllers.indexOf(InvoiceLinesExportController);
    expect(index).toBeGreaterThan(-1);
    expect(index).toBeLessThan(controllers.indexOf(FinanceInvoiceController));
  });
});
