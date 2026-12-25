import { Column, Entity, Index, OneToMany, type Relation } from 'typeorm';
import { BaseGoodsReceiptEntity } from '@/v2/core/data/goods-receipts/entities/base-goods-receipt.entity';
import type { GarageGoodsReceiptLine } from './garage-goods-receipt-line.entity';

@Entity('goods_receipts_garage')
export class GarageGoodsReceipt extends BaseGoodsReceiptEntity {
  @Index()
  @Column({
    type: 'varchar',
    length: 50,
    default: 'UNPAID',
    name: 'payment_status',
  })
  paymentStatus: string;

  /** Kho nhận hàng của phiếu; null là Kho chính của chi nhánh. */
  @Column({ type: 'uuid', nullable: true, name: 'warehouse_id' })
  warehouseId?: string | null;

  /** Đơn mua garage nguồn; null khi nhập không qua PO. */
  @Index()
  @Column({
    type: 'uuid',
    name: 'garage_procurement_order_id',
    nullable: true,
  })
  garageProcurementOrderId?: string | null;

  @OneToMany('GarageGoodsReceiptLine', (line: any) => line.receipt, {
    cascade: true,
  })
  lines?: Relation<GarageGoodsReceiptLine[]>;
}
