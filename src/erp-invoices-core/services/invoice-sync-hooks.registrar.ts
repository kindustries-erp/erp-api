import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';

import {
  InvoiceSyncHookContext,
  InvoiceSyncHookRegistry,
} from '@/v2/modules/einvoice-sync-finance';

import { VinfastPartsService } from '../../vinfast-parts/vinfast-parts.service';
import { InvoiceCategoryAutopostService } from './sub-services/invoice-category-autopost.service';

export const VINFAST_HOOK = 'vinfast-parts';
export const AUTOPOST_HOOK = 'invoice-category-autopost';

/**
 * Việc V1 cần chạy sau mỗi lượt đồng bộ GDT của V2 (dữ liệu đã mirror về `erp_invoices`):
 * - Sổ phụ tùng VinFast: lượt theo khoảng ngày thì làm lại danh mục (IN) và sổ cái trong khoảng;
 *   đồng bộ một hóa đơn thì chỉ sổ cái của hóa đơn đó. Tải lại hàng loạt không chạy (như V1).
 *   Nhập XML: danh mục (IN) và sổ cái của các hóa đơn mới tạo.
 * - Phân loại AI và tự hạch toán cho hóa đơn IN đã tải chi tiết. Nhập XML chạy nền
 *   (không giữ request nhập file, như V1).
 */
@Injectable()
export class InvoiceSyncHooksRegistrar implements OnModuleInit {
  private readonly logger = new Logger(InvoiceSyncHooksRegistrar.name);

  constructor(
    private readonly registry: InvoiceSyncHookRegistry,
    private readonly vinfastParts: VinfastPartsService,
    @Optional() private readonly autopost?: InvoiceCategoryAutopostService,
  ) {}

  onModuleInit() {
    this.registry.register(VINFAST_HOOK, (ctx) => this.syncVinfast(ctx));
    this.registry.register(AUTOPOST_HOOK, (ctx) => this.classifyIn(ctx));
  }

  async syncVinfast(ctx: InvoiceSyncHookContext): Promise<void> {
    if (ctx.trigger === 'range') {
      const range = {
        progress$: ctx.progress$,
        dateFrom: ctx.dateFrom,
        dateTo: ctx.dateTo,
      };
      if (ctx.direction === 'IN') await this.vinfastParts.syncCatalog(range);
      await this.vinfastParts.syncLedger(range);
    } else if (ctx.trigger === 'detail' && ctx.invoiceIds.length > 0) {
      await this.vinfastParts.syncLedger({ invoiceIds: ctx.invoiceIds });
    } else if (ctx.trigger === 'xml' && ctx.invoiceIds.length > 0) {
      const byIds = { invoiceIds: ctx.invoiceIds, progress$: ctx.progress$ };
      if (ctx.direction === 'IN') await this.vinfastParts.syncCatalog(byIds);
      await this.vinfastParts.syncLedger(byIds);
    }
  }

  async classifyIn(ctx: InvoiceSyncHookContext): Promise<void> {
    if (!this.autopost || ctx.direction !== 'IN') return;
    const run = this.classifyAll(ctx.invoiceIds);
    if (ctx.trigger !== 'xml') await run;
  }

  private async classifyAll(invoiceIds: string[]): Promise<void> {
    if (!this.autopost) return;
    for (const id of invoiceIds) {
      await this.autopost
        .classifyAndAutoPost(id)
        .catch((err) =>
          this.logger.warn(
            `Phân loại AI/tự hạch toán lỗi cho hóa đơn ${id}: ${err?.message}`,
          ),
        );
    }
  }
}
