import { Entity, Index } from 'typeorm';
import { BaseStockTransactionEntity } from '@/v2/core/flows/inventory-movements';

/** Sổ giao dịch kho hóa đơn garage. Chỉ ghi thêm, không sửa hay xóa. */
@Entity('garage_invoice_stock_transactions')
@Index('ix_garage_invoice_stock_transactions_document', [
  'documentType',
  'documentId',
])
@Index('ix_garage_invoice_stock_transactions_item', [
  'ledgerScope',
  'branchId',
  'itemCode',
  'transactionDate',
])
export class GarageInvoiceStockTransaction extends BaseStockTransactionEntity {}
