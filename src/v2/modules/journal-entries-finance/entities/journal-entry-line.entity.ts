import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  type Relation,
} from 'typeorm';
import { CoreBaseEntity } from '@/v2/core/platform/base';
import { ChartOfAccount } from '@/v2/modules/chart-of-accounts-management/entities/chart-of-account.entity';
import { JournalEntryEntity } from './journal-entry.entity';

/** Một dòng Nợ hoặc Có. `account_id` trỏ `chart_of_accounts_management`. */
@Entity('journal_entry_lines_finance')
export class JournalEntryLineEntity extends CoreBaseEntity {
  @Index('IDX_journal_entry_lines_finance_entry_id')
  @Column({ type: 'uuid', name: 'entry_id' })
  entryId: string;

  @ManyToOne(() => JournalEntryEntity, (entry) => entry.lines, {
    onDelete: 'CASCADE',
    orphanedRowAction: 'delete',
  })
  @JoinColumn({
    name: 'entry_id',
    foreignKeyConstraintName: 'FK_journal_entry_lines_finance_entry',
  })
  entry: Relation<JournalEntryEntity>;

  @Index('IDX_journal_entry_lines_finance_account_id')
  @Column({ type: 'uuid', name: 'account_id' })
  accountId: string;

  @ManyToOne(() => ChartOfAccount)
  @JoinColumn({
    name: 'account_id',
    foreignKeyConstraintName: 'FK_journal_entry_lines_finance_account',
  })
  account?: ChartOfAccount;

  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  /** Cờ hóa đơn của dòng: 1 có hóa đơn, 0 không hóa đơn, null khi chưa xác định. */
  @Column({ type: 'smallint', name: 'invoice_flag', nullable: true })
  invoiceFlag: number | null;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    name: 'debit',
    default: 0,
  })
  debit: string;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    name: 'credit',
    default: 0,
  })
  credit: string;

  @Column({ type: 'text', name: 'description', nullable: true })
  description: string | null;

  @Column({ type: 'int', name: 'sort', default: 0 })
  sort: number;

  /** Đối tượng công nợ của dòng; chỉ dòng tài khoản 131/331 có giá trị. */
  @Column({ type: 'uuid', name: 'partner_id', nullable: true })
  partnerId: string | null;
}
