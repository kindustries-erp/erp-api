import { Column, Entity, Index, OneToMany } from 'typeorm';
import { CoreSoftDeletableEntity } from '@/v2/core/platform/base';
import type {
  JournalOrigin,
  JournalSourceType,
  JournalStatus,
  PostingWarningCode,
} from '@/v2/core/flows/posting/contracts/posting-flow-core.contract';
import { JournalEntryLineEntity } from './journal-entry-line.entity';

/** Nhật ký chung V2. Bút toán vào ở `PENDING`, chỉ duyệt mới thành `POSTED` và có số. */
@Entity('journal_entries_finance')
@Index('UQ_journal_entries_finance_entry_no', ['entryNo'], {
  unique: true,
  where: '"entry_no" IS NOT NULL',
})
@Index('UQ_journal_entries_finance_live_source', ['sourceType', 'sourceId'], {
  unique: true,
  where: `"is_deleted" = false AND "source_id" IS NOT NULL AND "status" IN ('PENDING', 'POSTED') AND "invoice_flag" IS NULL`,
})
@Index(
  'UQ_journal_entries_finance_live_book',
  ['sourceType', 'sourceId', 'invoiceFlag'],
  {
    unique: true,
    where: `"is_deleted" = false AND "source_id" IS NOT NULL AND "status" IN ('PENDING', 'POSTED') AND "invoice_flag" IS NOT NULL`,
  },
)
export class JournalEntryEntity extends CoreSoftDeletableEntity {
  @Column({ type: 'varchar', length: 50, name: 'entry_no', nullable: true })
  entryNo: string | null;

  @Column({ type: 'varchar', length: 20, name: 'source_type' })
  sourceType: JournalSourceType;

  @Index('IDX_journal_entries_finance_source_id')
  @Column({ type: 'uuid', name: 'source_id', nullable: true })
  sourceId: string | null;

  @Index('IDX_journal_entries_finance_status')
  @Column({ type: 'varchar', length: 20, name: 'status', default: 'PENDING' })
  status: JournalStatus;

  @Column({ type: 'varchar', length: 10, name: 'origin', default: 'AUTO' })
  origin: JournalOrigin;

  @Column({ type: 'boolean', name: 'manually_edited', default: false })
  manuallyEdited: boolean;

  /** Chứng từ nguồn đã đổi so với lúc dựng bút toán. */
  @Column({ type: 'boolean', name: 'is_stale', default: false })
  isStale: boolean;

  @Index('IDX_journal_entries_finance_entry_date')
  @Column({ type: 'date', name: 'entry_date' })
  entryDate: string;

  @Column({ type: 'date', name: 'document_date', nullable: true })
  documentDate: string | null;

  /** Đối tượng của bút toán (danh mục đối tác gốc); các dòng 131/331 lấy theo cột này. */
  @Column({ type: 'uuid', name: 'partner_id', nullable: true })
  partnerId: string | null;

  @Column({ type: 'text', name: 'description', nullable: true })
  description: string | null;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'subject_name',
    nullable: true,
  })
  subjectName: string | null;

  @Column({ type: 'varchar', length: 255, name: 'reference', nullable: true })
  reference: string | null;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    name: 'total_amount',
    default: 0,
  })
  totalAmount: string;

  /** Sổ của bút toán: 1 có hóa đơn, 0 không hóa đơn, null khi chưa rõ hoặc bút toán cũ còn trộn hai sổ. */
  @Column({ type: 'smallint', name: 'invoice_flag', nullable: true })
  invoiceFlag: number | null;

  @Column({ type: 'uuid', name: 'branch_ids', array: true, default: '{}' })
  branchIds: string[];

  @Column({
    type: 'varchar',
    length: 64,
    name: 'source_fingerprint',
    nullable: true,
  })
  sourceFingerprint: string | null;

  @Column({ type: 'jsonb', name: 'warnings', default: () => "'[]'" })
  warnings: PostingWarningCode[];

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column({ type: 'uuid', name: 'approved_by', nullable: true })
  approvedBy: string | null;

  @Column({ type: 'timestamptz', name: 'approved_at', nullable: true })
  approvedAt: Date | null;

  @Column({ type: 'uuid', name: 'rejected_by', nullable: true })
  rejectedBy: string | null;

  @Column({ type: 'timestamptz', name: 'rejected_at', nullable: true })
  rejectedAt: Date | null;

  @Column({ type: 'uuid', name: 'cancelled_by', nullable: true })
  cancelledBy: string | null;

  @Column({ type: 'timestamptz', name: 'cancelled_at', nullable: true })
  cancelledAt: Date | null;

  @Column({ type: 'text', name: 'status_reason', nullable: true })
  statusReason: string | null;

  @OneToMany(() => JournalEntryLineEntity, (line) => line.entry, {
    cascade: true,
  })
  lines: JournalEntryLineEntity[];
}
