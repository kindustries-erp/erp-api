import type { StockLedgerConfig } from '@/v2/core/flows/inventory-movements';
import { GarageItem } from '@/v2/modules/items-garage/entities/garage-item.entity';
import { GarageWarehouse } from '@/v2/modules/warehouses-garage/entities/garage-warehouse.entity';
import {
  pickingWarehouseIds,
  receivingWarehouseId,
  returningWarehouseId,
} from '@/v2/modules/warehouses-garage/helpers/garage-warehouse-lookup.helper';
import { InventoryMovementsGarageBalance } from '../entities/inventory-movements-garage-balance.entity';
import { InventoryMovementsGarageCostLayer } from '../entities/inventory-movements-garage-cost-layer.entity';
import { InventoryMovementsGarageTransaction } from '../entities/inventory-movements-garage-transaction.entity';
import { InventoryMovementsGarageWarehouseBalance } from '../entities/inventory-movements-garage-warehouse-balance.entity';

/** Tiền tố số phiếu kho Garage, dùng chung cho lúc cấp số thật và lúc xem số dự kiến. */
export const GARAGE_STOCK_VOUCHER_PREFIX = {
  receipt: 'GSR',
  issue: 'GSI',
  adjustment: 'GSA',
  transfer: 'GST',
} as const;

/**
 * Cấu hình sổ tồn của Garage: bảng riêng garage_stock_*, phạm vi GARAGE, bình quân gia quyền.
 * Bảng tồn lấy dòng từ danh mục items_garage (mã đang dùng), số dư nối theo mã hàng.
 * Đổi phương pháp giá vốn sau khi đã có số dư là sai số tồn cũ, nên không đổi ở đây khi chưa có kế hoạch migrate.
 */
export const INVENTORY_MOVEMENTS_GARAGE_LEDGER: StockLedgerConfig = {
  ledgerScope: 'GARAGE',
  costingMethod: 'WEIGHTED_AVG',
  tables: {
    balance: InventoryMovementsGarageBalance,
    transaction: InventoryMovementsGarageTransaction,
    costLayer: InventoryMovementsGarageCostLayer,
  },
  // Nhập vào Kho chính, xuất lấy kho xưởng rồi kho chính; phiếu có chọn kho thì theo phiếu.
  warehouses: {
    balance: InventoryMovementsGarageWarehouseBalance,
    catalog: GarageWarehouse,
    receiving: receivingWarehouseId,
    picking: pickingWarehouseIds,
    returning: returningWarehouseId,
  },
  // Xuất hàng không hóa đơn trước, hết mới lấy hàng có hóa đơn.
  invoiceBuckets: [0, 1],
  // Món chỉ có trên hóa đơn không vào kho thật.
  itemCatalog: {
    entity: GarageItem,
    groupField: 'itemGroup',
    where: 'i.isInvoiceOnly = false',
  },
};
