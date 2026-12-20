import { Column, Entity, Index } from 'typeorm';
import { BaseBranchEntity } from '@/v2/core/platform/branches';

/**
 * Chi nhánh toàn hệ thống (v2). Bảng `branches_management`, đổi tên từ `erp_branches`
 * và giữ nguyên id/dữ liệu. Mã chỉ duy nhất trong các bản ghi chưa xóa mềm.
 */
@Entity({ name: 'branches_management' })
@Index('UQ_branches_management_code_active', ['code'], {
  unique: true,
  where: '"is_deleted" = false',
})
@Index('UQ_branches_management_garage_default', ['isGarageDefault'], {
  unique: true,
  where: '"is_garage_default" = true AND "is_deleted" = false',
})
export class BranchManagement extends BaseBranchEntity {
  /** Chi nhánh điền sẵn cho chứng từ garage; cả hệ thống có tối đa một. */
  @Column({ type: 'boolean', name: 'is_garage_default', default: false })
  isGarageDefault: boolean;
}
