import { Entity, Index } from 'typeorm';
import { BaseStockCostLayerEntity } from '@/v2/core/flows/inventory-movements';

/** Lớp giá FIFO của kho hóa đơn garage (chỉ dùng khi sổ đổi sang FIFO). */
@Entity('garage_invoice_stock_cost_layers')
@Index('ix_garage_invoice_stock_cost_layers_fifo', [
  'ledgerScope',
  'branchId',
  'itemCode',
  'receivedAt',
])
export class GarageInvoiceStockCostLayer extends BaseStockCostLayerEntity {}
