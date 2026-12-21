import { Injectable, OnModuleInit } from '@nestjs/common';

import {
  InvoiceSyncHookContext,
  InvoiceSyncHookRegistry,
} from '@/v2/modules/einvoice-sync-finance/invoice-sync-hook.registry';
import { GarageInvoiceStockService } from './garage-invoice-stock.service';

export const GARAGE_INVOICE_STOCK_HOOK = 'garage-invoice-stock';

/**
 * Sau mỗi lượt đồng bộ hóa đơn (Cổng Thuế, nhập XML) đã commit: tự ghép dòng với mã hàng garage và ghi kho
 * hóa đơn cho các hóa đơn của lượt. Chưa đặt `GARAGE_INVOICE_STOCK_FROM` thì không làm gì.
 * Lỗi của từng hóa đơn đã được service ghi log, không làm hỏng lượt đồng bộ.
 */
@Injectable()
export class GarageInvoiceStockHookRegistrar implements OnModuleInit {
  constructor(
    private readonly registry: InvoiceSyncHookRegistry,
    private readonly stock: GarageInvoiceStockService,
  ) {}

  onModuleInit(): void {
    this.registry.register(GARAGE_INVOICE_STOCK_HOOK, (ctx) => this.run(ctx));
  }

  async run(ctx: InvoiceSyncHookContext): Promise<void> {
    if (!this.stock.enabledFrom()) return;
    // Kèm hóa đơn lệch sổ không nằm trong lượt này: đã xóa, bị thay thế, bị hủy, hoặc mất dòng sau khi sửa tay
    const ids = [
      ...ctx.invoiceIds,
      ...(await this.stock.findStaleInvoiceIds()),
    ];
    if (ids.length === 0) return;
    await this.stock.syncInvoices(ids, null);
  }
}
