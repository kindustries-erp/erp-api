import { QueryRunner } from 'typeorm';
import { SeedGarageCustomerPermissions20261205100100 } from './20261205100100-seed-garage-customer-permissions';

describe('SeedGarageCustomerPermissions20261205100100', () => {
  const makeRunner = () => {
    const query = jest.fn((_sql: string, _params?: unknown[]) =>
      Promise.resolve([]),
    );
    return { runner: { query } as unknown as QueryRunner, query };
  };

  it('up() sao chép đủ CRUD từ quyền garage, không cấp trùng', async () => {
    const { runner, query } = makeRunner();
    await new SeedGarageCustomerPermissions20261205100100().up(runner);

    expect(query.mock.calls[0][1]).toEqual([
      'garage',
      'garage_customers',
      ['read', 'create', 'update', 'delete'],
    ]);
    expect(query.mock.calls[0][0]).toContain('NOT EXISTS');
  });

  it('down() chỉ xóa resource garage_customers', async () => {
    const { runner, query } = makeRunner();
    await new SeedGarageCustomerPermissions20261205100100().down(runner);

    expect(query.mock.calls[0][0]).toContain(`"resource" = 'garage_customers'`);
  });
});
