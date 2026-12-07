import { QueryRunner } from 'typeorm';

import { AddReceptionReceivedCareCampaign20261207090000 } from './20261207090000-add-reception-received-care-campaign';

describe('AddReceptionReceivedCareCampaign20261207090000', () => {
  const makeRunner = () => {
    const query = jest.fn(() => Promise.resolve([]));
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it('up() thêm reception_id, mở rộng CHECK và seed cài đặt tắt với template 678505', async () => {
    const { runner, query } = makeRunner();
    await new AddReceptionReceivedCareCampaign20261207090000().up(runner);
    const sql = sqlOf(query);

    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "reception_id" uuid');
    expect(sql).toContain(
      `CHECK ("campaign" IN ('THANKS_AFTER_SERVICE', 'BIRTHDAY', 'RECEPTION_RECEIVED', 'TEST'))`,
    );
    expect(sql).toContain(`'BIRTH_DATE', 'RECEPTION_RECEIVED')`);
    expect(sql).toContain(
      `VALUES ('RECEPTION_RECEIVED', false, NULL, NULL, '678505')`,
    );
    expect(sql).toContain('ON CONFLICT ("key") DO NOTHING');
  });

  it('down() xóa tin, cài đặt của chiến dịch rồi trả CHECK cũ và bỏ cột', async () => {
    const { runner, query } = makeRunner();
    await new AddReceptionReceivedCareCampaign20261207090000().down(runner);
    const sql = sqlOf(query);

    expect(sql).toContain(`WHERE "campaign" = 'RECEPTION_RECEIVED'`);
    expect(sql).toContain(`WHERE "key" = 'RECEPTION_RECEIVED'`);
    expect(sql).toContain(
      `CHECK ("campaign" IN ('THANKS_AFTER_SERVICE', 'BIRTHDAY', 'TEST'))`,
    );
    expect(sql).toContain('DROP COLUMN IF EXISTS "reception_id"');
  });
});
