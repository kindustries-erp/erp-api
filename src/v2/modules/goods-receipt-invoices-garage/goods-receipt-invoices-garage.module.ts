import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { InventoryMovementsCoreModule } from '@/v2/core/flows/inventory-movements';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import { InventoryMovementsGarageInvoiceLedgerModule } from '@/v2/modules/inventory-movements-garage-invoice-ledger/inventory-movements-garage-invoice-ledger.module';
import { GoodsReceiptInvoiceController } from './controllers/goods-receipt-invoice.controller';
import { ReceiptInvoiceDocumentController } from './controllers/receipt-invoice-document.controller';
import { GoodsReceiptInvoiceMatch } from './entities/goods-receipt-invoice-match.entity';
import { GoodsReceiptNoInvoice } from './entities/goods-receipt-no-invoice.entity';
import { GoodsReceiptInvoicesGarageService } from './goods-receipt-invoices-garage.service';
import { ReceiptInvoiceDocumentService } from './services/receipt-invoice-document.service';
import { ReceiptInvoiceListenerService } from './services/receipt-invoice-listener.service';
import { ReceiptInvoiceMatchService } from './services/receipt-invoice-match.service';
import { ReceiptInvoiceQueryService } from './services/receipt-invoice-query.service';
import { ReceiptNoInvoiceService } from './services/receipt-no-invoice.service';

/**
 * Hóa đơn của phiếu nhập kho Garage: ba trạng thái (chờ, đã có, không có hóa đơn), tự khớp với dòng hóa đơn mua và
 * chốt không có hóa đơn. Nghe `DOCUMENT_CHANGED` của hóa đơn và kho để tự khớp.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([GoodsReceiptInvoiceMatch, GoodsReceiptNoInvoice]),
    InventoryMovementsCoreModule,
    InventoryMovementsGarageInvoiceLedgerModule,
  ],
  controllers: [
    GoodsReceiptInvoiceController,
    ReceiptInvoiceDocumentController,
  ],
  providers: [
    FlowIdempotencyStore,
    GoodsReceiptInvoicesGarageService,
    ReceiptInvoiceQueryService,
    ReceiptInvoiceMatchService,
    ReceiptInvoiceDocumentService,
    ReceiptNoInvoiceService,
    ReceiptInvoiceListenerService,
  ],
})
export class GoodsReceiptInvoicesGarageModule {}
