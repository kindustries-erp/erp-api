import { QueryRunner } from 'typeorm';

import { CreateCustomerCareSettings20261205130000 } from './20261205130000-create-customer-care-settings';

describe('CreateCustomerCareSettings20261205130000', () => {
  const makeRunner = () => {
    const query = jest.fn(() => Promise.resolve([]));
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it('up() tạo bảng settings với key duy nhất và giới hạn số ngày theo D13', async () => {
    const { runner, query } = makeRunner();
    await new CreateCustomerCareSettings20261205130000().up(runner);
    const sql = sqlOf(query);

    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "customer_care_settings_garage"',
    );
    expect(sql).toContain(
      'CONSTRAINT "UQ_customer_care_settings_garage_key" UNIQUE ("key")',
    );
    expect(sql).toContain('"delay_days" BETWEEN 1 AND 30');
    expect(sql).toContain('"days_before" BETWEEN 0 AND 7');
    expect(sql).toContain('"enabled" boolean NOT NULL DEFAULT false');
    expect(sql).toContain('"max_per_phone_30d" smallint NOT NULL DEFAULT 2');
    expect(sql).toContain('"low_rating_notify_user_ids" uuid[]');
  });

  it('up() không có cột token (token chỉ nằm trong env, D10)', async () => {
    const { runner, query } = makeRunner();
    await new CreateCustomerCareSettings20261205130000().up(runner);

    expect(sqlOf(query)).not.toMatch(/token/i);
  });

  it('up() seed 2 chiến dịch ở trạng thái tắt, chạy lại không trùng', async () => {
    const { runner, query } = makeRunner();
    await new CreateCustomerCareSettings20261205130000().up(runner);
    const sql = sqlOf(query);

    expect(sql).toContain("('THANKS_AFTER_SERVICE', false, 3, NULL, '678505')");
    expect(sql).toContain("('BIRTHDAY', false, NULL, 0, NULL)");
    expect(sql).toContain('ON CONFLICT ("key") DO NOTHING');
  });

  it('down() xóa bảng', async () => {
    const { runner, query } = makeRunner();
    await new CreateCustomerCareSettings20261205130000().down(runner);

    expect(query).toHaveBeenCalledWith(
      'DROP TABLE IF EXISTS "customer_care_settings_garage"',
    );
  });
});
