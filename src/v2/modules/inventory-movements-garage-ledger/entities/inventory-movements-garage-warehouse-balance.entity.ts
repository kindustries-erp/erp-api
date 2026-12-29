import { Entity, Unique } from 'typeorm';
import { BaseStockWarehouseBalanceEntity } from '@/v2/core/flows/inventory-movements';

/** Số lượng tồn theo từng kho của garage. Giá trị tồn nằm ở số dư chi nhánh (`garage_stock_balances`). */
@Entity('garage_stock_warehouse_balances')
@Unique('ux_garage_stock_warehouse_balances_key', [
  'ledgerScope',
  'warehouseId',
  'itemCode',
  'invoiceFlag',
])
export class InventoryMovementsGarageWarehouseBalance extends BaseStockWarehouseBalanceEntity {}
