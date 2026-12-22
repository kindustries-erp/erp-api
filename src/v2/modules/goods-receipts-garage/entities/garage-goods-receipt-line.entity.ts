import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  type Relation,
} from 'typeorm';
import { BaseGoodsReceiptLineEntity } from '@/v2/core/data/goods-receipts/entities/base-goods-receipt-line.entity';
import type { GarageGoodsReceipt } from './garage-goods-receipt.entity';

@Entity('goods_receipt_lines_garage')
export class GarageGoodsReceiptLine extends BaseGoodsReceiptLineEntity {
  @Index()
  @Column({ type: 'uuid', name: 'garage_goods_receipt_id' })
  garageGoodsReceiptId: string;

  /** Dòng đơn mua garage được nhận; bắt buộc khi phiếu thuộc một đơn mua. */
  @Index()
  @Column({
    type: 'uuid',
    name: 'procurement_order_line_id',
    nullable: true,
  })
  procurementOrderLineId?: string | null;

  /**
   * Hàng có hóa đơn mua (true, kể cả hóa đơn chưa về) hay không có hóa đơn (false).
   * Dòng không hóa đơn hạch toán ngay khi ghi sổ phiếu; dòng có hóa đơn chờ hóa đơn mua.
   */
  @Column({ type: 'boolean', name: 'has_invoice', default: true })
  hasInvoice: boolean;

  @ManyToOne('GarageGoodsReceipt', (receipt: any) => receipt.lines, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'garage_goods_receipt_id' })
  receipt?: Relation<GarageGoodsReceipt>;
}
