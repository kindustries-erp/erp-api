import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export type ReceiptInvoiceMatchedBy = 'AUTO' | 'MANUAL';

/** Số lượng của một dòng phiếu nhập Garage đã có hóa đơn, theo từng dòng hóa đơn mua đã ghép mã hàng. */
@Entity('goods_receipt_invoice_matches_garage')
@Index('ux_gr_invoice_matches_garage_pair', ['receiptLineId', 'linkId'], {
  unique: true,
})
@Index('ix_gr_invoice_matches_garage_link', ['linkId'])
export class GoodsReceiptInvoiceMatch {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'receipt_line_id' })
  receiptLineId: string;

  /** Liên kết dòng hóa đơn (`invoice_item_links_garage.id`). */
  @Column({ type: 'uuid', name: 'link_id' })
  linkId: string;

  @Column({ type: 'numeric', precision: 18, scale: 3 })
  qty: string;

  @Column({ type: 'varchar', length: 8, name: 'matched_by' })
  matchedBy: ReceiptInvoiceMatchedBy;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'uuid', name: 'removed_by', nullable: true })
  removedBy: string | null;

  /** Kế toán đã gỡ cặp này: không tính vào số đã khớp và không tự khớp lại, chỉ khớp tay mới dùng lại. */
  @Column({ type: 'timestamptz', name: 'removed_at', nullable: true })
  removedAt: Date | null;
}
