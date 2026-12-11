import { getMetadataArgsStorage, QueryRunner } from 'typeorm';
import { BaseEmployeeEntity } from '../v2/core/employees-core/entities/base-employee.entity';
import { EmployeesManagementBankAccount20261201120000 } from './20261201120000-employees-management-bank-account';

describe('EmployeesManagementBankAccount20261201120000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn<Promise<unknown[]>, [string]>(() =>
      Promise.resolve([]),
    );
    await new EmployeesManagementBankAccount20261201120000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map(([sql]) => sql);
  };

  it('up(): 4 cột nullable và FK sang banks_management (xóa ngân hàng → để trống)', async () => {
    expect(await run('up')).toEqual([
      `ALTER TABLE "employees_management" ADD COLUMN IF NOT EXISTS "bank_id" uuid`,
      `ALTER TABLE "employees_management" ADD COLUMN IF NOT EXISTS "bank_account_number" varchar(50)`,
      `ALTER TABLE "employees_management" ADD COLUMN IF NOT EXISTS "bank_account_name" varchar(255)`,
      `ALTER TABLE "employees_management" ADD COLUMN IF NOT EXISTS "bank_branch" varchar(255)`,
      `ALTER TABLE "employees_management" ADD CONSTRAINT "FK_employees_management_bank_id" FOREIGN KEY ("bank_id") REFERENCES "banks_management"("id") ON DELETE SET NULL`,
    ]);
  });

  it('down(): bỏ FK rồi bỏ 4 cột', async () => {
    const sqls = await run('down');
    expect(sqls[0]).toContain(
      'DROP CONSTRAINT IF EXISTS "FK_employees_management_bank_id"',
    );
    expect(sqls.slice(1)).toEqual(
      [
        'bank_branch',
        'bank_account_name',
        'bank_account_number',
        'bank_id',
      ].map(
        (c) =>
          `ALTER TABLE "employees_management" DROP COLUMN IF EXISTS "${c}"`,
      ),
    );
  });

  it('entity khai báo đủ 4 cột nullable', () => {
    const cols = getMetadataArgsStorage().columns.filter(
      (c) => c.target === BaseEmployeeEntity,
    );
    const byName = (name: string) =>
      cols.find((c) => c.options.name === name)?.options;
    expect(byName('bank_id')).toMatchObject({ type: 'uuid', nullable: true });
    expect(byName('bank_account_number')).toMatchObject({
      type: 'varchar',
      length: 50,
      nullable: true,
    });
    expect(byName('bank_account_name')).toMatchObject({
      type: 'varchar',
      length: 255,
      nullable: true,
    });
    expect(byName('bank_branch')).toMatchObject({
      type: 'varchar',
      length: 255,
      nullable: true,
    });
  });
});
