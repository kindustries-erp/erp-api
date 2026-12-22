import { Entity, Index } from 'typeorm';
import { BaseApprovalEventEntity } from '@/v2/core/engines/approval/entities/base-approval-event.entity';

/**
 * Nhật ký mọi bước chuyển trạng thái của chứng từ duyệt: PR, PO (erp và garage)
 * và chứng từ kho (inventory-movements-*). Bảng chỉ ghi thêm, không sửa, không xóa.
 */
@Entity({ name: 'approval_events_management' })
@Index('IDX_approval_events_management_doc', ['docType', 'docId', 'createdAt'])
export class ApprovalEvent extends BaseApprovalEventEntity {}
