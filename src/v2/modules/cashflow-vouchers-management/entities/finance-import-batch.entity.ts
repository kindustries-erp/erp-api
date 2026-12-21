import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';

import { FinanceBankAccount } from './finance-bank-account.entity';
import { FinanceCashBook } from './finance-cash-book.entity';

/** Một lần import sao kê. `id` trùng `import_batch_id` của các dòng tiền; hoàn tác chỉ đánh dấu, không xóa. */
@Entity('finance_import_batches')
@Index('IDX_finance_import_batches_bank_account', [
  'bankAccountId',
  'createdAt',
])
@Index('IDX_finance_import_batches_cash_book', ['cashBookId', 'createdAt'])
export class FinanceImportBatch {
  @PrimaryColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 10, name: 'source_type' })
  sourceType: 'BANK' | 'CASH';

  @Column({ type: 'uuid', name: 'bank_account_id', nullable: true })
  bankAccountId: string | null;

  @Column({ type: 'uuid', name: 'cash_book_id', nullable: true })
  cashBookId: string | null;

  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @Column({ type: 'integer', name: 'created_count', default: 0 })
  createdCount: number;

  @Column({ type: 'integer', name: 'updated_count', default: 0 })
  updatedCount: number;

  @Column({ type: 'integer', name: 'skipped_count', default: 0 })
  skippedCount: number;

  /** Khoảng ngày giao dịch (giờ VN) có trong file. */
  @Column({ type: 'date', name: 'date_from', nullable: true })
  dateFrom: string | null;

  @Column({ type: 'date', name: 'date_to', nullable: true })
  dateTo: string | null;

  @Column({ type: 'varchar', length: 64, name: 'created_by', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'timestamptz', name: 'rolled_back_at', nullable: true })
  rolledBackAt: Date | null;

  @Column({
    type: 'varchar',
    length: 64,
    name: 'rolled_back_by',
    nullable: true,
  })
  rolledBackBy: string | null;

  @ManyToOne(() => FinanceBankAccount, { nullable: true })
  @JoinColumn({
    name: 'bank_account_id',
    foreignKeyConstraintName: 'FK_finance_import_batches_bank_account',
  })
  bankAccount?: FinanceBankAccount | null;

  @ManyToOne(() => FinanceCashBook, { nullable: true })
  @JoinColumn({
    name: 'cash_book_id',
    foreignKeyConstraintName: 'FK_finance_import_batches_cash_book',
  })
  cashBook?: FinanceCashBook | null;
}
