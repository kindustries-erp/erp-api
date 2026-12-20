import type { StockLedgerConfig } from '@/v2/core/flows/inventory-movements';
import { GarageItem } from '@/v2/modules/items-garage/entities/garage-item.entity';
import { GarageInvoiceStockBalance } from '../entities/garage-invoice-stock-balance.entity';
import { GarageInvoiceStockCostLayer } from '../entities/garage-invoice-stock-cost-layer.entity';
import { GarageInvoiceStockTransaction } from '../entities/garage-invoice-stock-transaction.entity';

/** Loại chứng từ ghi trong sổ kho hóa đơn: một lần ghi sổ của một dòng hóa đơn (`posting_id` của liên kết). */
export const GARAGE_INVOICE_STOCK_DOCUMENT = 'GARAGE_INVOICE_LINE';

/**
 * Sổ kho hóa đơn garage: bảng riêng `garage_invoice_stock_*`, phạm vi `GARAGE_INVOICE`, bình quân gia quyền.
 * Tăng theo hóa đơn mua vào, giảm theo hóa đơn bán ra; không liên quan số liệu kho thật (`GARAGE`).
 * Dùng chung danh mục `items_garage` nên danh mục xuất hóa đơn liệt kê đủ mã đang dùng.
 */
export const INVENTORY_MOVEMENTS_GARAGE_INVOICE_LEDGER: StockLedgerConfig = {
  ledgerScope: 'GARAGE_INVOICE',
  costingMethod: 'WEIGHTED_AVG',
  tables: {
    balance: GarageInvoiceStockBalance,
    transaction: GarageInvoiceStockTransaction,
    costLayer: GarageInvoiceStockCostLayer,
  },
  // Mọi dòng đến từ hóa đơn.
  invoiceBuckets: [1],
  itemCatalog: { entity: GarageItem, groupField: 'itemGroup' },
};
