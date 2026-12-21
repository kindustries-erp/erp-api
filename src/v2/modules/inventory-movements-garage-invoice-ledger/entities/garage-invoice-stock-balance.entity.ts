import { Entity, Index } from 'typeorm';
import { BaseStockBalanceEntity } from '@/v2/core/flows/inventory-movements';

/** Số dư kho hóa đơn garage (kho theo hóa đơn mua bán, tách khỏi kho thật `garage_stock_balances`). */
@Entity('garage_invoice_stock_balances')
@Index(
  'ux_garage_invoice_stock_balances_scope_branch_item',
  ['ledgerScope', 'branchId', 'itemCode', 'invoiceFlag'],
  { unique: true, where: '"branch_id" IS NOT NULL' },
)
@Index(
  'ux_garage_invoice_stock_balances_scope_nobranch_item',
  ['ledgerScope', 'itemCode', 'invoiceFlag'],
  { unique: true, where: '"branch_id" IS NULL' },
)
export class GarageInvoiceStockBalance extends BaseStockBalanceEntity {}
