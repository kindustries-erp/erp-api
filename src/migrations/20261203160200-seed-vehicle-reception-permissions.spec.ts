import { QueryRunner } from 'typeorm';
import { SeedVehicleReceptionPermissions20261203160200 } from './20261203160200-seed-vehicle-reception-permissions';

describe('SeedVehicleReceptionPermissions20261203160200', () => {
  const makeRunner = () => {
    const query = jest.fn((_sql: string, _params?: unknown[]) =>
      Promise.resolve([]),
    );
    return { runner: { query } as unknown as QueryRunner, query };
  };

  it('up() sao chép quyền từ garage: phiếu đủ CRUD, Setting chỉ read', async () => {
    const { runner, query } = makeRunner();
    await new SeedVehicleReceptionPermissions20261203160200().up(runner);
    const params = (
      query.mock.calls as unknown as Array<[string, unknown[]]>
    ).map(([, p]) => p);

    expect(params).toEqual([
      [
        'garage',
        'garage_vehicle_receptions',
        ['read', 'create', 'update', 'delete'],
      ],
      ['garage', 'garage_vehicle_check_templates', ['read']],
    ]);
    expect(query.mock.calls[0][0]).toContain('NOT EXISTS');
  });

  it('down() chỉ xóa hai resource mới', async () => {
    const { runner, query } = makeRunner();
    await new SeedVehicleReceptionPermissions20261203160200().down(runner);
    const sql = query.mock.calls[0][0];

    expect(sql).toContain(
      `"resource" IN ('garage_vehicle_receptions', 'garage_vehicle_check_templates')`,
    );
  });
});
