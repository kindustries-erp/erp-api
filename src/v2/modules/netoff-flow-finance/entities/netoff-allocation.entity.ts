import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';

const ACTIVE = '"reversed_at" IS NULL AND "reversal_of_id" IS NULL';

/**
 * Sổ cấn trừ V2. Bất biến: không sửa số tiền, không xóa; chỉ đảo (`reversed_at` trên dòng gốc
 * + dòng đảo trỏ `reversal_of_id`). Còn hiệu lực = chưa đảo và không phải dòng đảo.
 * Không FK tới nguồn/đích: loại nguồn và đích mở rộng được (hóa đơn, garage, công nợ).
 */
@Entity('finance_netoff_allocations')
@Check('CHK_finance_netoff_allocations_amount', '"amount" > 0')
@Index('UQ_finance_netoff_allocations_key', ['idempotencyKey'], {
  unique: true,
})
@Index('UQ_finance_netoff_allocations_reversal_of', ['reversalOfId'], {
  unique: true,
  where: '"reversal_of_id" IS NOT NULL',
})
@Index('IDX_finance_netoff_allocations_source', ['sourceType', 'sourceId'], {
  where: ACTIVE,
})
@Index('IDX_finance_netoff_allocations_target', ['targetType', 'targetId'], {
  where: ACTIVE,
})
export class NetoffAllocation extends CoreAuditedEntity {
  @Column({ type: 'varchar', length: 30, name: 'source_type' })
  sourceType: string;

  @Column({ type: 'uuid', name: 'source_id' })
  sourceId: string;

  @Column({ type: 'varchar', length: 30, name: 'target_type' })
  targetType: string;

  @Column({ type: 'uuid', name: 'target_id' })
  targetId: string;

  /** Hạn mức tiền của nguồn mà dòng này tiêu (tách theo loại đích). */
  @Column({ type: 'varchar', length: 20 })
  pool: string;

  /** Luôn dương. */
  @Column({ type: 'numeric', precision: 18, scale: 2 })
  amount: string;

  @Column({ type: 'varchar', length: 160, name: 'idempotency_key' })
  idempotencyKey: string;

  @Column({ type: 'uuid', name: 'reversal_of_id', nullable: true })
  reversalOfId: string | null;

  /** Dòng gốc mà dòng này đảo; chỉ để khai FK, không nạp kèm. */
  @ManyToOne(() => NetoffAllocation, { nullable: true })
  @JoinColumn({
    name: 'reversal_of_id',
    foreignKeyConstraintName: 'FK_finance_netoff_allocations_reversal',
  })
  reversalOf?: NetoffAllocation | null;

  @Column({ type: 'timestamptz', name: 'reversed_at', nullable: true })
  reversedAt: Date | null;

  @Column({ type: 'text', name: 'reverse_reason', nullable: true })
  reverseReason: string | null;

  /** NATIVE (ghi ở V2) hoặc LEGACY (dòng đã chốt từ cấn trừ V1 trước khi V2 làm chủ). */
  @Column({ type: 'varchar', length: 20, default: 'NATIVE' })
  origin: string;

  /** Thời điểm đã soi sang bảng V1. */
  @Column({ type: 'timestamptz', name: 'mirrored_at', nullable: true })
  mirroredAt: Date | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  /** Lô file đối chiếu sinh ra dòng này (nếu có). */
  @Column({ type: 'uuid', name: 'batch_id', nullable: true })
  batchId: string | null;

  @Column({ type: 'varchar', length: 64, name: 'actor_id', nullable: true })
  actorId: string | null;
}
