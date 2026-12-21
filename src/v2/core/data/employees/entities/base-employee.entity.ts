import { Column } from 'typeorm';
import { CoreSoftDeletableEntity } from '../../../platform/base/entities/core-soft-deletable.entity';

/**
 * Cột chung của nhân viên cho mọi ngành. Lõi chỉ giữ cột: bảng (`employees_management`) và
 * ràng buộc unique một phần thuộc module `employees-management`.
 * Kế thừa chuỗi base-core: `id`, `extra_data`, `created_at`/`updated_at` (timestamptz), `is_deleted`.
 */
export abstract class BaseEmployeeEntity extends CoreSoftDeletableEntity {
  @Column({ type: 'varchar', length: 255, name: 'employee_code' })
  employeeCode: string;

  @Column({ type: 'varchar', length: 255, name: 'full_name' })
  fullName: string;

  @Column({ type: 'varchar', length: 255, name: 'email', nullable: true })
  email: string | null;

  @Column({ type: 'varchar', length: 255, name: 'phone', nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', length: 50, name: 'status', default: 'ACTIVE' })
  status: string;

  // Chỉ users-management ghi (liên kết 1-1 tài khoản); API nhân viên không nhận field này
  @Column({ type: 'uuid', name: 'user_id', nullable: true })
  userId: string | null;

  @Column({ type: 'text', name: 'address', nullable: true })
  address: string | null;

  @Column({ type: 'text', name: 'notes', nullable: true })
  notes: string | null;

  @Column({ type: 'timestamptz', name: 'birth_date', nullable: true })
  birthDate: Date | null;

  @Column({ type: 'timestamptz', name: 'start_date', nullable: true })
  startDate: Date | null;

  @Column({ type: 'timestamptz', name: 'leave_date', nullable: true })
  leaveDate: Date | null;

  @Column({ type: 'varchar', length: 255, name: 'job_title', nullable: true })
  jobTitle: string | null;

  /** Mã phòng ban theo danh mục cố định (`employee-org.catalog.ts` của employees-management). */
  @Column({ type: 'varchar', length: 255, name: 'department', nullable: true })
  department: string | null;

  /** Mã hình thức làm việc: APPRENTICE (học việc) / PROBATION (thử việc) / OFFICIAL (chính thức). */
  @Column({
    type: 'varchar',
    length: 20,
    name: 'employment_type',
    nullable: true,
  })
  employmentType: string | null;

  /**
   * Các chi nhánh nhân viên làm việc (một người có thể làm nhiều nơi). Mảng rỗng = chưa gán.
   * Cột mảng không có FK: module tự kiểm chi nhánh tồn tại khi ghi. GIN index tạo trong migration.
   */
  @Column({
    type: 'uuid',
    array: true,
    name: 'branch_ids',
    default: () => "'{}'",
  })
  branchIds: string[];

  // CCCD/CMND: dữ liệu nhạy cảm. Không đưa vào tìm kiếm chung, response chỉ trả bản che
  @Column({ type: 'varchar', length: 20, name: 'national_id', nullable: true })
  nationalId: string | null;

  /** Tài khoản nhận lương: ngân hàng trong danh mục `banks_management` (FK, xóa ngân hàng → để trống) */
  @Column({ type: 'uuid', name: 'bank_id', nullable: true })
  bankId: string | null;

  @Column({
    type: 'varchar',
    length: 50,
    name: 'bank_account_number',
    nullable: true,
  })
  bankAccountNumber: string | null;

  /** Tên chủ tài khoản, lưu viết HOA không dấu như ngân hàng hiển thị */
  @Column({
    type: 'varchar',
    length: 255,
    name: 'bank_account_name',
    nullable: true,
  })
  bankAccountName: string | null;

  @Column({ type: 'varchar', length: 255, name: 'bank_branch', nullable: true })
  bankBranch: string | null;
}
