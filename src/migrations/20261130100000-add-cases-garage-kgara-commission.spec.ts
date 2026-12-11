import { getMetadataArgsStorage, QueryRunner } from 'typeorm';
import { CaseGarage } from '../v2/modules/cases-garage/entities/case-garage.entity';
import { AddCasesGarageKgaraCommission20261130100000 } from './20261130100000-add-cases-garage-kgara-commission';

describe('AddCasesGarageKgaraCommission20261130100000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn<Promise<unknown[]>, [string]>(() =>
      Promise.resolve([]),
    );
    await new AddCasesGarageKgaraCommission20261130100000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map(([sql]) => sql);
  };

  it('up() chỉ thêm một cột bắt buộc, mặc định 0', async () => {
    expect(await run('up')).toEqual([
      'ALTER TABLE "cases_garage" ADD COLUMN IF NOT EXISTS "kgara_commission_amount" numeric(18,2) NOT NULL DEFAULT 0',
    ]);
  });

  it('down() chỉ xóa cột đã thêm', async () => {
    expect(await run('down')).toEqual([
      'ALTER TABLE "cases_garage" DROP COLUMN IF EXISTS "kgara_commission_amount"',
    ]);
  });

  it('entity khai báo đúng cột migration tạo', () => {
    const column = getMetadataArgsStorage().columns.find(
      (c) =>
        c.target === CaseGarage && c.propertyName === 'kgaraCommissionAmount',
    );

    expect(column?.options).toMatchObject({
      name: 'kgara_commission_amount',
      type: 'numeric',
      precision: 18,
      scale: 2,
      default: 0,
    });
    expect(column?.options.nullable).toBeFalsy();
  });
});
