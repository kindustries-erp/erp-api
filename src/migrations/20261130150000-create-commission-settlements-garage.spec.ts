import { getMetadataArgsStorage, QueryRunner } from 'typeorm';
import { CommissionSettlementGarage } from '../v2/modules/debts-flow-garage/entities/commission-settlement-garage.entity';
import { CreateCommissionSettlementsGarage20261130150000 } from './20261130150000-create-commission-settlements-garage';

describe('CreateCommissionSettlementsGarage20261130150000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn<Promise<unknown[]>, [string]>(() =>
      Promise.resolve([]),
    );
    await new CreateCommissionSettlementsGarage20261130150000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map(([sql]) => sql);
  };

  it('up() chỉ tạo bảng mới và 2 chỉ mục, không đụng dữ liệu', async () => {
    const sql = await run('up');

    expect(sql).toHaveLength(3);
    expect(sql.join('\n')).not.toMatch(/\b(INSERT|UPDATE|DELETE|ALTER|DROP)\b/);
    expect(sql[1]).toContain('WHERE "is_deleted" = false');
  });

  it('down() chỉ xóa bảng vừa tạo', async () => {
    expect(await run('down')).toEqual([
      'DROP TABLE IF EXISTS "commission_settlements_garage"',
    ]);
  });

  it('mọi cột của entity có trong câu tạo bảng', async () => {
    const [createTable] = await run('up');
    const columns = getMetadataArgsStorage().columns.filter(
      (c) => c.target === CommissionSettlementGarage,
    );

    expect(columns).toHaveLength(14);
    for (const column of columns) {
      expect(createTable).toContain(
        `"${column.options.name ?? column.propertyName}" `,
      );
    }
  });
});
