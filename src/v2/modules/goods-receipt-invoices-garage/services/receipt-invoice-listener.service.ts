import { Injectable, OnModuleInit } from '@nestjs/common';

import { FlowEventBus } from '@/v2/core/platform/flow-events';
import { ReceiptInvoiceMatchService } from './receipt-invoice-match.service';

/**
 * Hóa đơn mua hoặc phiếu nhập vừa đổi: bỏ cặp không còn đúng rồi tự khớp cặp rõ ràng, sau đó báo hạch toán làm mới
 * bút toán của hóa đơn liên quan. Bus nuốt lỗi của người nghe, nên lỗi khớp không làm hỏng việc ghi sổ hay đồng bộ.
 * Sự kiện phát lại đi qua đây lần nữa nhưng không còn gì để khớp nên dừng.
 */
@Injectable()
export class ReceiptInvoiceListenerService implements OnModuleInit {
  constructor(
    private readonly bus: FlowEventBus,
    private readonly matches: ReceiptInvoiceMatchService,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe(
      'DOCUMENT_CHANGED',
      'goods-receipt-invoices-garage',
      async ({ scope, ids, actorId }) => {
        if (scope !== 'INVOICE' && scope !== 'STOCK') return;
        const target =
          scope === 'INVOICE' ? { invoiceIds: ids } : { receiptIds: ids };
        const dropped = await this.matches.dropStale(target);
        const { invoiceIds } = await this.matches.autoMatch(target, actorId);
        await this.refreshInvoices([...dropped, ...invoiceIds], actorId);
      },
    );
  }

  /** Báo hạch toán dựng lại bút toán của các hóa đơn. */
  async refreshInvoices(ids: string[], actorId: string | null): Promise<void> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return;
    await this.bus.publish([
      { type: 'DOCUMENT_CHANGED', scope: 'INVOICE', ids: unique, actorId },
    ]);
  }

  /** Báo hạch toán dựng hoặc gỡ bút toán của lần chốt và hóa đơn gắn phiếu nhập. */
  async refreshStock(ids: string[], actorId: string | null): Promise<void> {
    if (ids.length === 0) return;
    await this.bus.publish([
      { type: 'DOCUMENT_CHANGED', scope: 'STOCK', ids, actorId },
    ]);
  }
}
