import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

/**
 * Một lần kế toán chốt dòng phiếu nhập không có hóa đơn. `id` cũng là số chứng từ chuyển ngăn trong sổ kho thật và
 * là nguồn bút toán `RECEIPT_NO_INVOICE`. Bỏ chốt thì ghi `reverted_at`, chốt lại thành dòng mới.
 */
@Entity('goods_receipt_no_invoice_garage')
export class GoodsReceiptNoInvoice {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'receipt_line_id' })
  receiptLineId: string;

  @Column({ type: 'numeric', precision: 18, scale: 3 })
  qty: string;

  /** Phần của `qty` đã xuất khỏi kho trước khi chốt: không chuyển ngăn, bút toán cân giữa hai sổ. */
  @Column({
    type: 'numeric',
    precision: 18,
    scale: 3,
    name: 'issued_qty',
    default: 0,
  })
  issuedQty: string;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'uuid', name: 'reverted_by', nullable: true })
  revertedBy: string | null;

  @Column({ type: 'timestamptz', name: 'reverted_at', nullable: true })
  revertedAt: Date | null;
}
