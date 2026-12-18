import { Injectable, Logger } from '@nestjs/common';

import { GdtCronStateHelper } from './helpers/gdt-cron-state.helper';

/**
 * Cron đồng bộ Cổng Thuế GDT đã chuyển sang V2 (`EinvoiceGdtSyncJob`, module `einvoice-sync-finance`):
 * V2 ghi `finance_invoices` rồi mirror về `erp_invoices`. V1 không còn heartbeat hay lượt sync riêng,
 * chỉ giữ thao tác trạng thái tạm dừng (dùng chung `GdtCronStateHelper`).
 */
@Injectable()
export class ErpInvoicesCronService {
  private readonly logger = new Logger(ErpInvoicesCronService.name);

  /** Mở khóa tự động đồng bộ sau khi người dùng cập nhật mật khẩu mới. */
  public resumeAfterPasswordUpdate() {
    GdtCronStateHelper.resume();
    this.logger.log(
      'Tự động đồng bộ Cổng Thuế GDT đã được mở khóa lại sau khi cập nhật mật khẩu mới.',
    );
  }

  public isAuthPaused(): boolean {
    return GdtCronStateHelper.isPaused();
  }
}
