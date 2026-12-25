import { Column, Entity, Index } from 'typeorm';
import { BaseStockTransactionEntity } from '@/v2/core/flows/inventory-movements';

/** Sổ giao dịch tồn Garage. Chỉ ghi thêm, không sửa hay xóa. */
@Entity('garage_stock_transactions')
@Index('ix_garage_stock_transactions_document', ['documentType', 'documentId'])
@Index('ix_garage_stock_transactions_item', [
  'ledgerScope',
  'branchId',
  'itemCode',
  'transactionDate',
])
export class InventoryMovementsGarageTransaction extends BaseStockTransactionEntity {
  /** Kho nhận hoặc kho lấy hàng của dòng giao dịch. */
  @Column({ type: 'uuid', name: 'warehouse_id', nullable: true })
  warehouseId?: string | null;
}
