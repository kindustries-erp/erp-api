import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** Trạng thái ghép của một dòng hóa đơn với mã hàng garage. Dòng chưa có bản ghi coi như `PENDING`. */
export const INVOICE_ITEM_LINK_STATUSES = [
  'PENDING',
  'MATCHED',
  'POSTED',
  'SHORT',
  'IGNORED',
] as const;
export type InvoiceItemLinkStatus = (typeof INVOICE_ITEM_LINK_STATUSES)[number];

export type InvoiceItemLinkMatchedBy = 'AUTO' | 'MANUAL';

/**
 * Liên kết một dòng hóa đơn (`finance_invoice_items`) với mã hàng garage và trạng thái ghi sổ kho hóa đơn.
 * `MATCHED`: đã có mã, chưa ghi sổ. `POSTED`: đã ghi sổ, `postingId` là chứng từ trong sổ.
 * `SHORT`: hóa đơn bán vượt tồn kho hóa đơn, chưa ghi sổ được. `IGNORED`: dòng không phải hàng kho.
 */
@Entity('invoice_item_links_garage')
@Index('ux_invoice_item_links_garage_item', ['invoiceItemId'], { unique: true })
@Index('ix_invoice_item_links_garage_invoice', ['invoiceId'])
@Index('ix_invoice_item_links_garage_status', ['status'])
export class InvoiceItemLinkGarage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'invoice_id' })
  invoiceId: string;

  @Column({ type: 'uuid', name: 'invoice_item_id' })
  invoiceItemId: string;

  /** `IN`: hóa đơn mua vào (tăng kho hóa đơn). `OUT`: hóa đơn bán ra (giảm). */
  @Column({ type: 'varchar', length: 8, name: 'direction' })
  direction: string;

  @Column({ type: 'varchar', length: 128, name: 'item_code', nullable: true })
  itemCode: string | null;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 3,
    name: 'qty',
    default: 0,
  })
  qty: string;

  /** Đơn giá trước thuế trên dòng hóa đơn mua; hóa đơn bán thì là giá vốn sổ tính lúc ghi. */
  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    name: 'unit_cost',
    default: 0,
  })
  unitCost: string;

  @Column({ type: 'varchar', length: 16, name: 'status', default: 'PENDING' })
  status: InvoiceItemLinkStatus;

  @Column({ type: 'varchar', length: 8, name: 'matched_by', nullable: true })
  matchedBy: InvoiceItemLinkMatchedBy | null;

  /** Id chứng từ trong sổ kho hóa đơn của lần ghi sổ hiện tại; mỗi lần ghi lại dùng id mới. */
  @Column({ type: 'uuid', name: 'posting_id', nullable: true })
  postingId: string | null;

  @Column({ type: 'text', name: 'note', nullable: true })
  note: string | null;

  @Column({ type: 'uuid', name: 'updated_by', nullable: true })
  updatedBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
