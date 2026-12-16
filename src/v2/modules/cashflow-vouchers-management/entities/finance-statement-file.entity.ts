import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { FinanceBankAccount } from './finance-bank-account.entity';
import { FinanceCashBook } from './finance-cash-book.entity';

@Entity('finance_statement_files')
export class FinanceStatementFile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'branch_id', type: 'uuid', nullable: true })
  branchId: string | null;

  @Column({ name: 'bank_account_id', type: 'uuid', nullable: true })
  bankAccountId: string | null;

  @Column({ name: 'cash_book_id', type: 'uuid', nullable: true })
  cashBookId: string | null;

  @Column({ name: 'period_date', type: 'varchar', length: 50, nullable: true })
  periodDate: string | null;

  @Column({ name: 'file_id', type: 'uuid' })
  fileId: string;

  @Column({ name: 'note', type: 'text', nullable: true })
  note: string | null;

  @Column({ name: 'is_deleted', type: 'boolean', default: false })
  isDeleted: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @ManyToOne(() => FinanceBankAccount)
  @JoinColumn({ name: 'bank_account_id' })
  bankAccount: FinanceBankAccount;

  @ManyToOne(() => FinanceCashBook)
  @JoinColumn({ name: 'cash_book_id' })
  cashBook: FinanceCashBook;
}
