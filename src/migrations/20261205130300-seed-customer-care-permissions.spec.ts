import { QueryRunner } from 'typeorm';
import { SeedCustomerCarePermissions20261205130300 } from './20261205130300-seed-customer-care-permissions';

describe('SeedCustomerCarePermissions20261205130300', () => {
  const makeRunner = () => {
    const query = jest.fn((_sql: string, _params?: unknown[]) =>
      Promise.resolve([]),
    );
    return { runner: { query } as unknown as QueryRunner, query };
  };

  it('up() sao chép đủ CRUD từ quyền garage, không cấp trùng', async () => {
    const { runner, query } = makeRunner();
    await new SeedCustomerCarePermissions20261205130300().up(runner);

    expect(query.mock.calls[0][1]).toEqual([
      'garage',
      'garage_customer_care',
      ['read', 'create', 'update', 'delete'],
    ]);
    expect(query.mock.calls[0][0]).toContain('NOT EXISTS');
  });

  it('down() chỉ xóa resource garage_customer_care', async () => {
    const { runner, query } = makeRunner();
    await new SeedCustomerCarePermissions20261205130300().down(runner);

    expect(query.mock.calls[0][0]).toContain(
      `"resource" = 'garage_customer_care'`,
    );
  });
});
