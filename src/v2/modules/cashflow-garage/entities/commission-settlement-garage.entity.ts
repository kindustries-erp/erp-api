import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type CommissionSettlementType = 'GENERAL' | 'ASSESSOR' | 'BROKER';
export type CommissionSettlementMethod = 'WITHIN_PAID' | 'OUTSIDE';
export type CommissionSettlementSource = 'AUTO_SPLIT' | 'ACCOUNTANT_LIST';

/** Hoa hồng theo đơn đã trả, ghi nhận từ dữ liệu cũ. Xem migration cùng tên. */
@Entity({ name: 'commission_settlements_garage' })
@Index(
  'UQ_commission_settlements_garage_active',
  ['caseId', 'commissionType', 'source'],
  { unique: true, where: '"is_deleted" = false' },
)
@Index('IDX_commission_settlements_garage_batch', ['batchId'])
export class CommissionSettlementGarage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'case_id' })
  caseId: string;

  @Column({ type: 'varchar', length: 20, name: 'commission_type' })
  commissionType: CommissionSettlementType;

  @Column({ type: 'numeric', precision: 18, scale: 2 })
  amount: string;

  @Column({ type: 'varchar', length: 20 })
  method: CommissionSettlementMethod;

  @Column({ type: 'varchar', length: 30 })
  source: CommissionSettlementSource;

  @Column({ type: 'date', name: 'paid_date', nullable: true })
  paidDate: string | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'varchar', length: 64, name: 'batch_id' })
  batchId: string;

  @Column({ type: 'varchar', length: 255, name: 'created_by', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;

  @Column({ type: 'boolean', name: 'is_deleted', default: false })
  isDeleted: boolean;

  @Column({ type: 'timestamptz', name: 'deleted_at', nullable: true })
  deletedAt: Date | null;
}
