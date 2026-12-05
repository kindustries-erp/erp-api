import { QueryRunner } from 'typeorm';
import { CreateGarageCustomers20261205100000 } from './20261205100000-create-garage-customers';

describe('CreateGarageCustomers20261205100000', () => {
  const makeRunner = () => {
    const query = jest.fn(() => Promise.resolve([]));
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it('up() tạo bảng khách, SĐT dạng Zalo và duy nhất trong khách chưa xóa', async () => {
    const { runner, query } = makeRunner();
    await new CreateGarageCustomers20261205100000().up(runner);
    const sql = sqlOf(query);

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "garage_customers"');
    expect(sql).toContain(`CHECK ("phone" ~ '^84[0-9]{9}$')`);
    expect(sql).toContain(
      `"UQ_garage_customers_phone" ON "garage_customers" ("phone") WHERE "is_deleted" = false`,
    );
    expect(sql).toContain(
      `"UQ_garage_customers_code" ON "garage_customers" ("code") WHERE "is_deleted" = false`,
    );
  });

  it('up() gắn customer_id có FK vào cả hai phiếu và thêm SĐT cho phiếu dịch vụ', async () => {
    const { runner, query } = makeRunner();
    await new CreateGarageCustomers20261205100000().up(runner);
    const sql = sqlOf(query);

    for (const table of ['vehicle_receptions_garage', 'cases_garage']) {
      expect(sql).toContain(
        `ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "customer_id" uuid`,
      );
      expect(sql).toContain(`FK_${table}_customer`);
    }
    expect(sql).toContain(
      `ALTER TABLE "cases_garage" ADD COLUMN IF NOT EXISTS "customer_phone"`,
    );
  });

  it('down() xóa cột trước rồi mới xóa bảng khách', async () => {
    const { runner, query } = makeRunner();
    await new CreateGarageCustomers20261205100000().down(runner);
    const statements = query.mock.calls.map((c: unknown[]) => c[0] as string);

    expect(statements.at(-1)).toBe('DROP TABLE IF EXISTS "garage_customers"');
    expect(statements.join('\n')).toContain(
      `ALTER TABLE "cases_garage" DROP COLUMN IF EXISTS "customer_id"`,
    );
  });
});
