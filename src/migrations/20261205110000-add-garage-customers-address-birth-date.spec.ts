import { QueryRunner } from 'typeorm';
import { AddGarageCustomersAddressBirthDate20261205110000 } from './20261205110000-add-garage-customers-address-birth-date';
import { DropGarageCustomersWardProvince20261205120000 } from './20261205120000-drop-garage-customers-ward-province';

const makeRunner = () => {
  const query = jest.fn((_sql: string) => Promise.resolve([]));
  return { runner: { query } as unknown as QueryRunner, query };
};

describe('AddGarageCustomersAddressBirthDate20261205110000', () => {
  it('up() chỉ thêm birth_date (date) và chạy lại được', async () => {
    const { runner, query } = makeRunner();
    await new AddGarageCustomersAddressBirthDate20261205110000().up(runner);

    const sql = query.mock.calls[0][0];
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "birth_date" date');
    expect(sql).not.toContain('ward');
  });

  it('down() xóa birth_date', async () => {
    const { runner, query } = makeRunner();
    await new AddGarageCustomersAddressBirthDate20261205110000().down(runner);

    expect(query.mock.calls[0][0]).toContain(
      'DROP COLUMN IF EXISTS "birth_date"',
    );
  });
});

describe('DropGarageCustomersWardProvince20261205120000', () => {
  it('up() bỏ ward và province nếu có', async () => {
    const { runner, query } = makeRunner();
    await new DropGarageCustomersWardProvince20261205120000().up(runner);

    const sql = query.mock.calls[0][0];
    expect(sql).toContain('DROP COLUMN IF EXISTS "ward"');
    expect(sql).toContain('DROP COLUMN IF EXISTS "province"');
  });
});
