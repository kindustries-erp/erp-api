import { ErpInvoicesCronService } from './erp-invoices-cron.service';
import { GdtCronStateHelper } from './helpers/gdt-cron-state.helper';

describe('ErpInvoicesCronService (V1, chỉ còn trạng thái tạm dừng)', () => {
  beforeEach(() => GdtCronStateHelper.resetStateForTest());

  it('không còn heartbeat hay lượt sync V1', () => {
    const service = new ErpInvoicesCronService() as any;
    expect(service.onModuleInit).toBeUndefined();
    expect(service.autoSyncCurrentMonth).toBeUndefined();
  });

  it('đọc và mở lại trạng thái tạm dừng dùng chung với cron V2', () => {
    const service = new ErpInvoicesCronService();
    GdtCronStateHelper.pauseDueToAuthError();
    expect(service.isAuthPaused()).toBe(true);
    service.resumeAfterPasswordUpdate();
    expect(service.isAuthPaused()).toBe(false);
  });
});
