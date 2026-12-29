import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  type Relation,
} from 'typeorm';
import { BaseStockVoucherLineEntity } from '@/v2/core/flows/inventory-movements';
import type { InventoryMovementsGarageTransfer } from './inventory-movements-garage-transfer.entity';

@Entity('garage_stock_transfer_lines')
export class InventoryMovementsGarageTransferLine extends BaseStockVoucherLineEntity {
  @Index()
  @Column({ type: 'uuid', name: 'voucher_id' })
  voucherId: string;

  @ManyToOne(
    'InventoryMovementsGarageTransfer',
    (voucher: any) => voucher.lines,
    {
      onDelete: 'CASCADE',
    },
  )
  @JoinColumn({ name: 'voucher_id' })
  voucher?: Relation<InventoryMovementsGarageTransfer>;
}
