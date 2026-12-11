import { getMetadataArgsStorage, QueryRunner } from 'typeorm';
import { BaseEmployeeEntity } from '../v2/core/employees-core/entities/base-employee.entity';
import { EmployeesManagementEmploymentType20261201140000 } from './20261201140000-employees-management-employment-type';

describe('EmployeesManagementEmploymentType20261201140000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn<Promise<unknown[]>, [string]>(() =>
      Promise.resolve([]),
    );
    await new EmployeesManagementEmploymentType20261201140000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map(([sql]) => sql);
  };

  it('up(): thêm cột employment_type varchar(20)', async () => {
    expect(await run('up')).toEqual([
      `ALTER TABLE "employees_management" ADD COLUMN IF NOT EXISTS "employment_type" varchar(20)`,
    ]);
  });

  it('down(): bỏ cột', async () => {
    expect(await run('down')).toEqual([
      `ALTER TABLE "employees_management" DROP COLUMN IF EXISTS "employment_type"`,
    ]);
  });

  it('entity khai báo employmentType khớp migration', () => {
    const column = getMetadataArgsStorage().columns.find(
      (c) =>
        c.target === BaseEmployeeEntity && c.propertyName === 'employmentType',
    );
    expect(column?.options).toMatchObject({
      name: 'employment_type',
      type: 'varchar',
      length: 20,
      nullable: true,
    });
  });
});
