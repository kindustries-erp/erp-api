import { Column } from 'typeorm';

import { BaseReconciliationBatchEntity } from './base-reconciliation-batch.entity';

/** Lô làm bằng file Excel hay trực tiếp trên web. */
export type ReconciliationChannel = 'FILE' | 'WEB';

/** Lô đối chiếu có phiên web. `D` là kiểu một mục nháp của module. KHÔNG gắn @Entity(). */
export abstract class BaseReconciliationWebBatchEntity<
  D = unknown,
> extends BaseReconciliationBatchEntity {
  @Column({ type: 'varchar', length: 10, default: 'FILE' })
  channel: ReconciliationChannel;

  /** Phiên web (kind EXPORT, channel WEB): các ô người dùng đang điền. Chỉ chủ phiên (`actorId`) đọc và sửa. */
  @Column({ type: 'jsonb', nullable: true })
  draft: D[] | null;

  /** Tăng sau mỗi lần lưu nháp hoặc lấy lại số liệu; bản cũ hơn không được ghi đè. */
  @Column({ type: 'integer', name: 'draft_version', default: 0 })
  draftVersion: number;
}
