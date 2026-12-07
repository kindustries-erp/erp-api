import { QueryRunner } from 'typeorm';

import { CreateCustomerCareMessages20261205130100 } from './20261205130100-create-customer-care-messages';

describe('CreateCustomerCareMessages20261205130100', () => {
  const makeRunner = () => {
    const query = jest.fn(() => Promise.resolve([]));
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it('up() tạo bảng tin với dedupe_key và tracking_id duy nhất', async () => {
    const { runner, query } = makeRunner();
    await new CreateCustomerCareMessages20261205130100().up(runner);
    const sql = sqlOf(query);

    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "customer_care_messages_garage"',
    );
    expect(sql).toContain(
      'CONSTRAINT "UQ_customer_care_messages_garage_dedupe_key" UNIQUE ("dedupe_key")',
    );
    expect(sql).toContain(
      'CONSTRAINT "UQ_customer_care_messages_garage_tracking_id" UNIQUE ("tracking_id")',
    );
    expect(sql).toContain(
      `CHECK ("phone" IS NULL OR "phone" ~ '^84[0-9]{9}$')`,
    );
    expect(sql).not.toMatch(/token/i);
  });

  it('up() giới hạn trạng thái tin, gồm SENDING và UNKNOWN (D14)', async () => {
    const { runner, query } = makeRunner();
    await new CreateCustomerCareMessages20261205130100().up(runner);
    const sql = sqlOf(query);

    for (const status of [
      'PENDING',
      'SENDING',
      'UNKNOWN',
      'SKIPPED_FREQUENCY',
      'CANCELLED_STALE',
      'CANCELLED_DISABLED',
    ]) {
      expect(sql).toContain(`'${status}'`);
    }
    expect(sql).toContain(
      `CHECK ("campaign" IN ('THANKS_AFTER_SERVICE', 'BIRTHDAY', 'TEST'))`,
    );
  });

  it('up() có index cho job gửi tin và cho đếm tần suất theo SĐT', async () => {
    const { runner, query } = makeRunner();
    await new CreateCustomerCareMessages20261205130100().up(runner);
    const sql = sqlOf(query);

    expect(sql).toContain(
      '"customer_care_messages_garage" ("status", "scheduled_at")',
    );
    expect(sql).toContain(
      '"customer_care_messages_garage" ("phone", "sent_at") WHERE "phone" IS NOT NULL',
    );
  });

  it('up() tạo bảng đánh giá: mỗi tin 1 đánh giá, 1–5 sao, trạng thái xử lý', async () => {
    const { runner, query } = makeRunner();
    await new CreateCustomerCareMessages20261205130100().up(runner);
    const sql = sqlOf(query);

    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "customer_care_feedbacks_garage"',
    );
    expect(sql).toContain(
      'CONSTRAINT "UQ_customer_care_feedbacks_garage_message_id" UNIQUE ("message_id")',
    );
    expect(sql).toContain('CHECK ("rating" BETWEEN 1 AND 5)');
    expect(sql).toContain(
      `CHECK ("handling_status" IN ('NEW', 'CONTACTED', 'RESOLVED'))`,
    );
  });

  it('down() xóa bảng đánh giá trước bảng tin', async () => {
    const { runner, query } = makeRunner();
    await new CreateCustomerCareMessages20261205130100().down(runner);
    const statements = query.mock.calls.map((c: unknown[]) => c[0] as string);

    expect(statements).toEqual([
      'DROP TABLE IF EXISTS "customer_care_feedbacks_garage"',
      'DROP TABLE IF EXISTS "customer_care_messages_garage"',
    ]);
  });
});
