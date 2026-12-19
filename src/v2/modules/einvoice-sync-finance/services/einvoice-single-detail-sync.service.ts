import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';

import type { GdtDirection, GdtSession } from '@/v2/core/engines/einvoice-gdt';

import { InvoiceSyncHookRegistry } from '../invoice-sync-hook.registry';
import { EinvoiceDetailSyncService } from './einvoice-detail-sync.service';
import { EinvoiceInvoiceStore } from './einvoice-invoice-store.service';
import { EinvoiceSyncProgress } from './einvoice-sync-progress.service';
import { GdtSessionService } from './gdt-session.service';

/** Cổng không đăng nhập được: web yêu cầu người dùng mở màn cấu hình Cổng Thuế. */
export const EINVOICE_PORTAL_SESSION_REQUIRED =
  'EINVOICE_PORTAL_SESSION_REQUIRED';
export const EINVOICE_DETAIL_SYNC_FAILED = 'EINVOICE_DETAIL_SYNC_FAILED';

export interface SingleDetailSyncResult {
  id: string;
  /** Cổng có trả chi tiết và đã áp vào hóa đơn. */
  detailSynced: boolean;
  /** Các bước không lấy được dữ liệu, để báo cho người dùng. */
  warnings: string[];
}

/** Đồng bộ lại một hóa đơn theo yêu cầu người dùng. Không làm được thì báo lỗi, không trả thành công. */
@Injectable()
export class EinvoiceSingleDetailSyncService {
  private readonly logger = new Logger(EinvoiceSingleDetailSyncService.name);

  constructor(
    private readonly sessions: GdtSessionService,
    private readonly store: EinvoiceInvoiceStore,
    private readonly details: EinvoiceDetailSyncService,
    private readonly hooks: InvoiceSyncHookRegistry,
    private readonly progress: EinvoiceSyncProgress,
  ) {}

  async sync(id: string): Promise<SingleDetailSyncResult> {
    const invoice = await this.store.findById(id);
    if (!invoice) throw new NotFoundException('INVOICE_NOT_FOUND');
    const session = await this.openSession(invoice.invoiceNo);

    let detailSynced = false;
    const warnings: string[] = [];
    try {
      await this.details.syncOne(invoice, session, {
        xml: 'when-needed',
        report: (line) => {
          if (line.stage === 'detail' && line.level === 'success')
            detailSynced = true;
          if (line.level === 'warn') warnings.push(line.message);
        },
      });
    } catch (err) {
      this.logger.warn(
        `Đồng bộ ${invoice.invoiceNo} lỗi: ${(err as Error).message}`,
      );
      throw new BadRequestException(EINVOICE_DETAIL_SYNC_FAILED);
    }
    await this.hooks.run({
      trigger: 'detail',
      direction: invoice.direction as GdtDirection,
      invoiceIds: [id],
      progress$: this.progress.progress$,
    });
    return { id, detailSynced, warnings };
  }

  private async openSession(invoiceNo: string): Promise<GdtSession> {
    try {
      return await this.sessions.ensureSession();
    } catch (err) {
      this.logger.warn(
        `Không có phiên Cổng để đồng bộ ${invoiceNo}: ${(err as Error).message}`,
      );
      throw new BadRequestException(EINVOICE_PORTAL_SESSION_REQUIRED);
    }
  }
}
