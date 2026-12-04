import { QueryRunner } from 'typeorm';
import { CreateVehicleReceptionsGarage20261203160000 } from './20261203160000-create-vehicle-receptions-garage';

describe('CreateVehicleReceptionsGarage20261203160000', () => {
  const makeRunner = () => {
    const query = jest.fn(() => Promise.resolve([]));
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const statementsOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string);

  it('up() tạo 4 bảng theo thứ tự phụ thuộc FK', async () => {
    const { runner, query } = makeRunner();
    await new CreateVehicleReceptionsGarage20261203160000().up(runner);
    const creates = statementsOf(query)
      .filter((s) => s.includes('CREATE TABLE'))
      .map((s) => /CREATE TABLE IF NOT EXISTS "(\w+)"/.exec(s)?.[1]);

    expect(creates).toEqual([
      'vehicle_check_templates_garage',
      'vehicle_receptions_garage',
      'vehicle_reception_checks_garage',
      'vehicle_reception_photos_garage',
    ]);
  });

  it('up() có ràng buộc cây, trạng thái, mức xăng và FK sang RO, file', async () => {
    const { runner, query } = makeRunner();
    await new CreateVehicleReceptionsGarage20261203160000().up(runner);
    const sql = statementsOf(query).join('\n');

    expect(sql).toContain(
      `CHECK (("kind" = 'ITEM') = ("parent_id" IS NOT NULL))`,
    );
    expect(sql).toContain(`"fuel_level" BETWEEN 0 AND 4`);
    expect(sql).toContain(
      `"status" IN ('DRAFT', 'RECEIVED', 'DELIVERED', 'CANCELLED')`,
    );
    expect(sql).toContain(
      `REFERENCES "cases_garage" ("id") ON DELETE SET NULL`,
    );
    expect(sql).toContain(`REFERENCES "file_attachments" ("id")`);
    expect(sql).toContain(
      `REFERENCES "vehicle_receptions_garage" ("id") ON DELETE CASCADE`,
    );
  });

  it('up() tạo index unique cho mã phiếu, mã cấu hình và hạng mục theo lần kiểm', async () => {
    const { runner, query } = makeRunner();
    await new CreateVehicleReceptionsGarage20261203160000().up(runner);
    const indexes = statementsOf(query).filter((s) =>
      s.startsWith('CREATE UNIQUE INDEX'),
    );

    expect(indexes).toHaveLength(3);
    expect(indexes.join('\n')).toContain(
      '"UQ_vehicle_receptions_garage_reception_no"',
    );
    expect(indexes.join('\n')).toContain(
      '"UQ_vehicle_check_templates_garage_code"',
    );
    expect(indexes.join('\n')).toContain(
      '("reception_id", "stage", "item_code")',
    );
  });

  it('down() xóa index rồi xóa bảng con trước bảng cha', async () => {
    const { runner, query } = makeRunner();
    await new CreateVehicleReceptionsGarage20261203160000().down(runner);
    const sql = statementsOf(query);
    const drops = sql
      .filter((s) => s.startsWith('DROP TABLE'))
      .map((s) => /"(\w+)"/.exec(s)?.[1]);

    expect(sql.findIndex((s) => s.startsWith('DROP TABLE'))).toBeGreaterThan(
      sql.findIndex((s) => s.startsWith('DROP INDEX')),
    );
    expect(drops).toEqual([
      'vehicle_reception_photos_garage',
      'vehicle_reception_checks_garage',
      'vehicle_receptions_garage',
      'vehicle_check_templates_garage',
    ]);
  });
});
