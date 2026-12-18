import { Column, Entity, Index } from 'typeorm';

import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';

import type {
  EinvoiceSyncRunKind,
  EinvoiceSyncRunStatus,
  EinvoiceSyncRunTrigger,
} from './einvoice-sync-run.types';

/**
 * Một lượt đồng bộ hóa đơn (Cổng Thuế, tải lại XML, nhập XML, PDF gốc). `id` chính là `runId`
 * mà client hoặc service sinh ra, để web nối lại terminal khi mở lại drawer hay tải lại trang.
 */
@Entity('einvoice_sync_runs_finance')
@Index('IDX_einvoice_sync_runs_finance_status', ['status'])
@Index('IDX_einvoice_sync_runs_finance_started', ['startedAt'])
export class EinvoiceSyncRunFinance extends CoreAuditedEntity {
  @Column({ type: 'varchar', length: 32 })
  kind: EinvoiceSyncRunKind;

  @Column({ type: 'varchar', length: 3, nullable: true })
  direction: string | null;

  @Column({ type: 'varchar', length: 16 })
  trigger: EinvoiceSyncRunTrigger;

  @Column({ type: 'varchar', length: 16, default: 'running' })
  status: EinvoiceSyncRunStatus;

  @Column({ type: 'int', default: 0 })
  current: number;

  @Column({ type: 'int', default: 0 })
  total: number;

  @Column({ type: 'text', name: 'last_message', nullable: true })
  lastMessage: string | null;

  @Column({ type: 'text', name: 'current_item', nullable: true })
  currentItem: string | null;

  /** `seq` của dòng log cuối đã ghi. */
  @Column({ type: 'int', name: 'last_seq', default: 0 })
  lastSeq: number;

  @Column({ type: 'uuid', name: 'started_by', nullable: true })
  startedBy: string | null;

  @Column({ type: 'timestamptz', name: 'started_at' })
  startedAt: Date;

  @Column({ type: 'timestamptz', name: 'finished_at', nullable: true })
  finishedAt: Date | null;

  /** Lần cuối nhận dòng log; lượt `running` mà heartbeat quá cũ coi là treo. */
  @Column({ type: 'timestamptz', name: 'heartbeat_at' })
  heartbeatAt: Date;
}
