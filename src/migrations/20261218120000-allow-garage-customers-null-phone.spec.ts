import { QueryRunner } from 'typeorm';

import { AllowGarageCustomersNullPhone20261218120000 } from './20261218120000-allow-garage-customers-null-phone';

describe('AllowGarageCustomersNullPhone20261218120000', () => {
  const runner = (nullCount = 0) => {
    const query = jest.fn((sql: string) =>
      Promise.resolve(sql.startsWith('SELECT') ? [{ count: nullCount }] : []),
    );
    return { query, qr: { query } as unknown as QueryRunner };
  };

  it('up() chỉ bỏ NOT NULL của phone, giữ CHECK và unique index', async () => {
    const { query, qr } = runner();
    await new AllowGarageCustomersNullPhone20261218120000().up(qr);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0]).toContain(
      'ALTER COLUMN "phone" DROP NOT NULL',
    );
  });

  it('down() đặt lại NOT NULL khi không còn khách thiếu SĐT', async () => {
    const { query, qr } = runner(0);
    await new AllowGarageCustomersNullPhone20261218120000().down(qr);
    expect(query.mock.calls[1][0]).toContain(
      'ALTER COLUMN "phone" SET NOT NULL',
    );
  });

  it('down() từ chối khi còn khách thiếu SĐT', async () => {
    const { query, qr } = runner(3);
    await expect(
      new AllowGarageCustomersNullPhone20261218120000().down(qr),
    ).rejects.toThrow('Còn 3 khách garage chưa có SĐT');
    expect(query).toHaveBeenCalledTimes(1);
  });
});
