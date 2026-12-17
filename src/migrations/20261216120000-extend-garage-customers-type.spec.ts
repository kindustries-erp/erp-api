import { QueryRunner } from 'typeorm';

import { GarageCustomerType } from '@/v2/modules/customers-garage/enums/garage-customer-type.enum';
import { ExtendGarageCustomersType20261216120000 } from './20261216120000-extend-garage-customers-type';

describe('ExtendGarageCustomersType20261216120000', () => {
  const runner = () => {
    const query = jest.fn((..._args: unknown[]) => Promise.resolve([]));
    return { query, qr: { query } as unknown as QueryRunner };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string);

  it('up() thay CHECK bằng danh sách khớp đủ enum GarageCustomerType', async () => {
    const { query, qr } = runner();
    await new ExtendGarageCustomersType20261216120000().up(qr);
    const [drop, add] = sqlOf(query);
    expect(drop).toContain(
      'DROP CONSTRAINT IF EXISTS "CHK_garage_customers_type"',
    );
    for (const t of Object.values(GarageCustomerType))
      expect(add).toContain(`'${t}'`);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('down() đưa loại mới về COMPANY trước khi siết lại CHECK cũ', async () => {
    const { query, qr } = runner();
    await new ExtendGarageCustomersType20261216120000().down(qr);
    const [update, , add] = sqlOf(query);
    expect(update).toContain(`SET "customer_type" = 'COMPANY'`);
    expect(add).toContain(`IN ('INDIVIDUAL', 'COMPANY')`);
    expect(add).not.toContain('INSURER');
  });
});
