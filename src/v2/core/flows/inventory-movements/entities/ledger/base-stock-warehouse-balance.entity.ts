import {
  Column,
  CreateDateColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Cột nền của số lượng tồn theo từng kho. Chỉ có số lượng: giá trị và giá vốn nằm ở số dư chi nhánh
 * (`BaseStockBalanceEntity`). Tổng các kho của một chi nhánh luôn bằng số dư chi nhánh đó.
 */
export abstract class BaseStockWarehouseBalanceEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 32, name: 'ledger_scope' })
  ledgerScope: string;

  @Column({ type: 'uuid', name: 'warehouse_id' })
  warehouseId: string;

  @Column({ type: 'varchar', length: 128, name: 'item_code' })
  itemCode: string;

  @Column({ type: 'smallint', name: 'invoice_flag', default: 0 })
  invoiceFlag: number;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 3,
    name: 'qty_on_hand',
    default: 0,
  })
  qtyOnHand: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
