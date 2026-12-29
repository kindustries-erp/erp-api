import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { InventoryMovementsCoreModule } from '@/v2/core/flows/inventory-movements';
import { EinvoiceSyncFinanceModule } from '@/v2/modules/einvoice-sync-finance/einvoice-sync-finance.module';
import { GarageItem } from '@/v2/modules/items-garage/entities/garage-item.entity';
import { InvoiceItemLinkController } from './controllers/invoice-item-link.controller';
import { InvoiceLedgerController } from './controllers/invoice-ledger.controller';
import { GarageInvoiceStockBalance } from './entities/garage-invoice-stock-balance.entity';
import { GarageInvoiceStockCostLayer } from './entities/garage-invoice-stock-cost-layer.entity';
import { GarageInvoiceStockTransaction } from './entities/garage-invoice-stock-transaction.entity';
import { InvoiceItemLinkGarage } from './entities/invoice-item-link-garage.entity';
import { ItemInvoiceAliasGarage } from './entities/item-invoice-alias-garage.entity';
import { InventoryMovementsGarageInvoiceLedgerService } from './inventory-movements-garage-invoice-ledger.service';
import { GarageInvoiceStockHookRegistrar } from './services/garage-invoice-stock-hook.registrar';
import { GarageInvoiceStockService } from './services/garage-invoice-stock.service';
import { InvoiceItemLinkCommandService } from './services/invoice-item-link-command.service';
import { InvoiceItemLinkQueryService } from './services/invoice-item-link-query.service';
import { InvoiceItemMatchService } from './services/invoice-item-match.service';
import { InvoiceReceiptOffsetService } from './services/invoice-receipt-offset.service';

/**
 * Kho hóa đơn garage: sổ riêng `garage_invoice_stock_*` tăng giảm theo hóa đơn mua bán, ghép dòng hóa đơn
 * với mã hàng `items_garage`, danh mục xuất hóa đơn. Móc vào sau đồng bộ hóa đơn qua `InvoiceSyncHookRegistry`.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      GarageInvoiceStockBalance,
      GarageInvoiceStockTransaction,
      GarageInvoiceStockCostLayer,
      InvoiceItemLinkGarage,
      ItemInvoiceAliasGarage,
      GarageItem,
    ]),
    InventoryMovementsCoreModule,
    EinvoiceSyncFinanceModule,
  ],
  controllers: [InvoiceLedgerController, InvoiceItemLinkController],
  providers: [
    InventoryMovementsGarageInvoiceLedgerService,
    InvoiceItemLinkQueryService,
    InvoiceItemMatchService,
    InvoiceReceiptOffsetService,
    GarageInvoiceStockService,
    InvoiceItemLinkCommandService,
    GarageInvoiceStockHookRegistrar,
  ],
  exports: [
    TypeOrmModule,
    GarageInvoiceStockService,
    InvoiceItemLinkCommandService,
    InvoiceItemMatchService,
  ],
})
export class InventoryMovementsGarageInvoiceLedgerModule {}
