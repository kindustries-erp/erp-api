import { getMetadataArgsStorage, QueryRunner } from 'typeorm';
import { BaseEmployeeEntity } from '../v2/core/employees-core/entities/base-employee.entity';
import { EmployeesManagementBranchIds20261201100000 } from './20261201100000-employees-management-branch-ids';

describe('EmployeesManagementBranchIds20261201100000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn<Promise<unknown[]>, [string]>(() =>
      Promise.resolve([]),
    );
    await new EmployeesManagementBranchIds20261201100000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map(([sql]) => sql);
  };

  it('up(): thêm mảng, chuyển dữ liệu cũ, GIN index, rồi mới bỏ FK và cột đơn', async () => {
    expect(await run('up')).toEqual([
      `ALTER TABLE "employees_management" ADD COLUMN IF NOT EXISTS "branch_ids" uuid[] NOT NULL DEFAULT '{}'`,
      `UPDATE "employees_management" SET "branch_ids" = ARRAY["branch_id"] WHERE "branch_id" IS NOT NULL`,
      `CREATE INDEX IF NOT EXISTS "IDX_employees_management_branch_ids" ON "employees_management" USING GIN ("branch_ids")`,
      `ALTER TABLE "employees_management" DROP CONSTRAINT IF EXISTS "FK_employees_management_branch_id"`,
      `ALTER TABLE "employees_management" DROP COLUMN IF EXISTS "branch_id"`,
    ]);
  });

  it('down(): dựng lại branch_id từ phần tử đầu, FK, rồi bỏ mảng', async () => {
    expect(await run('down')).toEqual([
      `ALTER TABLE "employees_management" ADD COLUMN IF NOT EXISTS "branch_id" uuid`,
      `UPDATE "employees_management" SET "branch_id" = "branch_ids"[1] WHERE cardinality("branch_ids") > 0`,
      `ALTER TABLE "employees_management" ADD CONSTRAINT "FK_employees_management_branch_id" FOREIGN KEY ("branch_id") REFERENCES "branches_management"("id") ON DELETE NO ACTION`,
      `DROP INDEX IF EXISTS "IDX_employees_management_branch_ids"`,
      `ALTER TABLE "employees_management" DROP COLUMN IF EXISTS "branch_ids"`,
    ]);
  });

  it('entity khai báo branch_ids uuid[] mặc định rỗng, không còn branch_id', () => {
    const columns = getMetadataArgsStorage().columns.filter(
      (c) => c.target === BaseEmployeeEntity,
    );
    const branchIds = columns.find((c) => c.propertyName === 'branchIds');
    expect(branchIds?.options).toMatchObject({
      name: 'branch_ids',
      type: 'uuid',
      array: true,
    });
    expect(columns.some((c) => c.options.name === 'branch_id')).toBe(false);
  });
});
