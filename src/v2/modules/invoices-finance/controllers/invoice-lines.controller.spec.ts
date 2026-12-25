import { MODULE_METADATA } from '@nestjs/common/constants';

import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import { FinanceInvoicesModule } from '../invoices-finance.module';
import { FinanceInvoiceController } from './finance-invoice.controller';
import { InvoiceLinesController } from './invoice-lines.controller';

describe('InvoiceLinesController', () => {
  const lines = {
    findAll: jest.fn(async () => ({ items: [] })),
    findColumnOptions: jest.fn(async () => ({ items: [] })),
  };
  const items = {
    findAll: jest.fn(async () => ({ items: [] })),
    findColumnOptions: jest.fn(async () => ({ items: [] })),
  };
  const ctrl = new InvoiceLinesController(lines as any, items as any);

  it('cần quyền đọc hóa đơn', () => {
    const read = { resource: ErpResource.INVOICES, action: ErpAction.READ };
    for (const handler of [
      ctrl.findAll,
      ctrl.columnOptions,
      ctrl.findItems,
      ctrl.itemColumnOptions,
    ]) {
      expect(Reflect.getMetadata(RBAC_PERMISSIONS_KEY, handler)).toEqual([
        read,
      ]);
    }
  });

  it('chuyển nguyên bộ lọc xuống service', async () => {
    const query = { direction: 'IN', partner_tax_code: '0300000001' };
    await ctrl.findAll(query, 'b-dt');
    await ctrl.columnOptions({ ...query, column: 'unit' }, 'b-dt');
    expect(lines.findAll).toHaveBeenCalledWith(query, 'b-dt');
    expect(lines.findColumnOptions).toHaveBeenCalledWith(
      { ...query, column: 'unit' },
      'b-dt',
    );
  });

  it('bảng theo mặt hàng dùng service riêng', async () => {
    const query = { direction: 'IN', partner_tax_code: '0300000001' };
    await ctrl.findItems(query, undefined);
    await ctrl.itemColumnOptions({ ...query, column: 'unit' }, undefined);
    expect(items.findAll).toHaveBeenCalledWith(query, undefined);
    expect(items.findColumnOptions).toHaveBeenCalledWith(
      { ...query, column: 'unit' },
      undefined,
    );
  });

  it('đăng ký trước `invoices/:id` để `lines` không bị hiểu thành id', () => {
    const controllers: unknown[] = Reflect.getMetadata(
      MODULE_METADATA.CONTROLLERS,
      FinanceInvoicesModule,
    );
    expect(controllers.indexOf(InvoiceLinesController)).toBeGreaterThan(-1);
    expect(controllers.indexOf(InvoiceLinesController)).toBeLessThan(
      controllers.indexOf(FinanceInvoiceController),
    );
  });
});
