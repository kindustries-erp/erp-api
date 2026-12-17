import { Entity, Index } from 'typeorm';
import { BaseEmployeeEntity } from '@/v2/core/employees-core';

/**
 * Nhân viên (v2). Bảng mới `employees_management`, tách khỏi `erp_employees` (v1).
 * Cột chung kế thừa `BaseEmployeeEntity` (lõi `employees-core`); ràng buộc unique một phần nằm ở module.
 * Chi nhánh là mảng `branch_ids` (nhiều nơi làm), không có quan hệ ORM. Ngày (sinh, vào làm, nghỉ) dùng timestamptz theo chuẩn v2.
 */
// Chỉ bản ghi chưa xóa mềm giữ mã duy nhất, để mã đã xóa dùng lại được
@Index('UQ_employees_management_code_active', ['employeeCode'], {
  unique: true,
  where: '"is_deleted" = false',
})
// Chỉ users-management ghi (liên kết 1-1 tài khoản)
@Index('UQ_employees_management_user_id', ['userId'], {
  unique: true,
  where: '"user_id" IS NOT NULL AND "is_deleted" = false',
})
@Index('UQ_employees_management_national_id_active', ['nationalId'], {
  unique: true,
  where: '"national_id" IS NOT NULL AND "is_deleted" = false',
})
@Entity({ name: 'employees_management' })
export class EmployeeManagement extends BaseEmployeeEntity {}
