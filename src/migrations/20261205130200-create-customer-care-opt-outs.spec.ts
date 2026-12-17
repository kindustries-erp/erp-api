import { QueryRunner } from 'typeorm';

import { CreateCustomerCareOptOuts20261205130200 } from './20261205130200-create-customer-care-opt-outs';

describe('CreateCustomerCareOptOuts20261205130200', () => {
  const makeRunner = () => {
    const query = jest.fn(() => Promise.resolve([]));
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it('up() tạo bảng cờ, bắt buộc có SĐT hoặc Zalo user_id', async () => {
    const { runner, query } = makeRunner();
    await new CreateCustomerCareOptOuts20261205130200().up(runner);
    const sql = sqlOf(query);

    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "customer_care_opt_outs_garage"',
    );
    expect(sql).toContain(
      'CHECK ("phone" IS NOT NULL OR "zalo_user_id" IS NOT NULL)',
    );
    expect(sql).toContain(
      `CHECK ("source" IN ('ZALO_WITHDRAW', 'ZALO_BLOCK', 'STAFF'))`,
    );
  });

  it('up() mỗi SĐT / user_id chỉ 1 cờ đang hiệu lực (unique một phần theo revoked_at)', async () => {
    const { runner, query } = makeRunner();
    await new CreateCustomerCareOptOuts20261205130200().up(runner);
    const sql = sqlOf(query);

    expect(sql).toContain(
      '"customer_care_opt_outs_garage" ("phone") WHERE "revoked_at" IS NULL',
    );
    expect(sql).toContain(
      '"customer_care_opt_outs_garage" ("zalo_user_id") WHERE "revoked_at" IS NULL',
    );
  });

  it('down() xóa bảng', async () => {
    const { runner, query } = makeRunner();
    await new CreateCustomerCareOptOuts20261205130200().down(runner);

    expect(query).toHaveBeenCalledWith(
      'DROP TABLE IF EXISTS "customer_care_opt_outs_garage"',
    );
  });
});
