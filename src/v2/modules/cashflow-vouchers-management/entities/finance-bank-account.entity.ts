import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { BranchManagement } from '@/v2/modules/branches-management/entities/branch-management.entity';
import { ErpChartOfAccount } from '@/accounting-core/entities/erp_chart_of_account.entity';
import {
  DEFAULT_FINANCE_BOOK_TYPE,
  type FinanceBookType,
} from '../constants/finance-book-type.constants';

@Entity({ name: 'finance_bank_accounts' })
export class FinanceBankAccount {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'branch_id' })
  branchId: string;

  @ManyToOne(() => BranchManagement)
  @JoinColumn({ name: 'branch_id' })
  branch: BranchManagement;

  @Column({ type: 'uuid', name: 'accounting_account_id', nullable: true })
  accountingAccountId: string | null;

  @ManyToOne(() => ErpChartOfAccount)
  @JoinColumn({ name: 'accounting_account_id' })
  accountingAccount: ErpChartOfAccount | null;

  @Column({ type: 'varchar', length: 50, name: 'bank_code' })
  bankCode: string;

  @Column({ type: 'varchar', length: 255, name: 'bank_name' })
  bankName: string;

  @Column({ type: 'varchar', length: 50, name: 'account_number' })
  accountNumber: string;

  @Column({ type: 'varchar', length: 255, name: 'account_name' })
  accountName: string;

  @Column({ type: 'varchar', length: 10, name: 'currency', default: 'VND' })
  currency: string;

  @Column({
    type: 'varchar',
    length: 20,
    name: 'book_type',
    default: DEFAULT_FINANCE_BOOK_TYPE,
  })
  bookType: FinanceBookType;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  @Column({ type: 'boolean', name: 'is_deleted', default: false })
  isDeleted: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
