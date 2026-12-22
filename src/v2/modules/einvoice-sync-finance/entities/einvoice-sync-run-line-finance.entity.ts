import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm';

import { CoreBaseEntity } from '@/v2/core/platform/base/entities/core-base.entity';

import type {
  EinvoiceSyncLevel,
  EinvoiceSyncStage,
} from '../services/einvoice-sync-progress.service';
import { EinvoiceSyncRunFinance } from './einvoice-sync-run-finance.entity';

/** Một dòng log của lượt đồng bộ, theo thứ tự `seq` tăng dần trong lượt. */
@Entity('einvoice_sync_run_lines_finance')
@Unique('UQ_einvoice_sync_run_lines_finance_run_seq', ['runId', 'seq'])
@Index('IDX_einvoice_sync_run_lines_finance_run', ['runId'])
export class EinvoiceSyncRunLineFinance extends CoreBaseEntity {
  @Column({ type: 'uuid', name: 'run_id' })
  runId: string;

  @ManyToOne(() => EinvoiceSyncRunFinance, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'run_id',
    foreignKeyConstraintName: 'FK_einvoice_sync_run_lines_finance_run',
  })
  run?: EinvoiceSyncRunFinance;

  @Column({ type: 'int' })
  seq: number;

  @Column({ type: 'varchar', length: 16 })
  stage: EinvoiceSyncStage;

  @Column({ type: 'varchar', length: 8 })
  level: EinvoiceSyncLevel;

  @Column({ type: 'text' })
  message: string;

  @Column({ type: 'text', name: 'current_item', nullable: true })
  currentItem: string | null;

  @Column({ type: 'varchar', length: 64, name: 'invoice_id', nullable: true })
  invoiceId: string | null;

  @Column({ type: 'int', default: 0 })
  current: number;

  @Column({ type: 'int', default: 0 })
  total: number;

  @Column({
    type: 'timestamptz',
    name: 'created_at',
    default: () => 'now()',
  })
  createdAt: Date;
}
