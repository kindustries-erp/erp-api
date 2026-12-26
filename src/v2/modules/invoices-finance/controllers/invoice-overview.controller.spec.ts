import { FinanceInvoicesModule } from '../invoices-finance.module';
import type { InvoiceOverviewService } from '../services/invoice-overview.service';
import { FinanceInvoiceController } from './finance-invoice.controller';
import { InvoiceOverviewController } from './invoice-overview.controller';

describe('InvoiceOverviewController', () => {
  it('truyền kỳ và chi nhánh header xuống service', async () => {
    const service = { overview: jest.fn().mockResolvedValue('ok') };
    const ctrl = new InvoiceOverviewController(
      service as unknown as InvoiceOverviewService,
    );
    const period = { date_from: '2026-12-01', date_to: '2026-12-26' };
    await expect(ctrl.overview(period, 'b-1')).resolves.toBe('ok');
    expect(service.overview).toHaveBeenCalledWith(period, 'b-1');
  });

  it('đăng ký trước FinanceInvoiceController để không rơi vào `:id`', () => {
    const list = Reflect.getMetadata(
      'controllers',
      FinanceInvoicesModule,
    ) as unknown[];
    expect(list.indexOf(InvoiceOverviewController)).toBeGreaterThanOrEqual(0);
    expect(list.indexOf(InvoiceOverviewController)).toBeLessThan(
      list.indexOf(FinanceInvoiceController),
    );
  });
});
