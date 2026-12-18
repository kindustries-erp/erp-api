import { Column } from 'typeorm';

import { CoreAuditedEntity } from '../../../platform/base/entities/core-audited.entity';
import type {
  ReconciliationBatchKind,
  ReconciliationBatchStatus,
} from '../contracts/reconciliation-batch.contract';

/**
 * Entity nền của lô đối chiếu bằng file. KHÔNG gắn @Entity(): module con đặt tên bảng
 * (`reconciliation_batches_<biến thể>`), khai quan hệ `parent`, index và các cột phạm vi riêng
 * (kỳ, tài khoản, chi nhánh, PDV...). Lô không xóa, chỉ đổi trạng thái.
 */
export abstract class BaseReconciliationBatchEntity extends CoreAuditedEntity {
  @Column({ type: 'varchar', length: 10 })
  kind: ReconciliationBatchKind;

  @Column({ type: 'varchar', length: 10 })
  status: ReconciliationBatchStatus;

  /** UPLOAD: lô EXPORT của file; REVERT: lô UPLOAD được hoàn tác. */
  @Column({ type: 'uuid', name: 'parent_id', nullable: true })
  parentId: string | null;

  @Column({ type: 'varchar', length: 255, name: 'file_name', nullable: true })
  fileName: string | null;

  @Column({ type: 'uuid', name: 'file_attachment_id', nullable: true })
  fileAttachmentId: string | null;

  /** EXPORT: ảnh chụp số liệu. UPLOAD: dòng đọc được, lỗi, `resultFile` sau khi áp. */
  @Column({ type: 'jsonb', default: () => "'{}'" })
  snapshot: Record<string, unknown>;

  /** Danh sách thay đổi; sau khi áp mỗi mục có cờ `applied`. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  changes: unknown[];

  /** Số thay đổi, lưu riêng để lịch sử không phải đọc `changes`. */
  @Column({ type: 'integer', name: 'change_count', default: 0 })
  changeCount: number;

  /** Số thay đổi đã áp. */
  @Column({ type: 'integer', name: 'applied_count', default: 0 })
  appliedCount: number;

  @Column({ type: 'varchar', length: 64, name: 'actor_id', nullable: true })
  actorId: string | null;

  @Column({ type: 'timestamptz', name: 'applied_at', nullable: true })
  appliedAt: Date | null;
}
