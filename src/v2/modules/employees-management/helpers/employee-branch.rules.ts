import type { EmployeeManagement } from '../entities/employee-management.entity';

/**
 * Nhân viên có làm ở chi nhánh này không. Hàm thuần.
 * Hợp lệ khi chứng từ không có chi nhánh, nhân viên chưa gán chi nhánh nào (làm mọi nơi),
 * hoặc chi nhánh nằm trong các nơi làm (`branchIds`).
 */
export function worksAtBranch(
  employee: Pick<EmployeeManagement, 'branchIds'>,
  branchId: string | null | undefined,
): boolean {
  const ids = employee.branchIds ?? [];
  return !branchId || ids.length === 0 || ids.includes(branchId);
}
