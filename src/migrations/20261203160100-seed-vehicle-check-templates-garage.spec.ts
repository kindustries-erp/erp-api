import { QueryRunner } from 'typeorm';
import {
  PHOTO_ANGLES,
  SECTIONS,
  SeedVehicleCheckTemplatesGarage20261203160100,
} from './20261203160100-seed-vehicle-check-templates-garage';

describe('SeedVehicleCheckTemplatesGarage20261203160100', () => {
  const makeRunner = () => {
    const query = jest.fn(() => Promise.resolve([]));
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const callsOf = (query: jest.Mock) =>
    query.mock.calls as unknown as Array<[string, unknown[] | undefined]>;

  it('dữ liệu seed có đủ 8 khối, mã không trùng trong khối và giữa các góc chụp', () => {
    expect(SECTIONS.map((s) => s.code)).toEqual([
      'INTERIOR',
      'WARNING_LIGHTS',
      'BELONGINGS',
      'EXTERIOR_LEFT_FRONT',
      'EXTERIOR_RIGHT_REAR',
      'ENGINE_BAY',
      'PRIORITY',
      'OTHER_INFO',
    ]);
    for (const section of SECTIONS) {
      const codes = section.items.map(([code]) => code);
      expect(new Set(codes).size).toBe(codes.length);
    }
    const angles = PHOTO_ANGLES.map(([code]) => code);
    expect(new Set(angles).size).toBe(angles.length);
    expect(angles).not.toContain('OTHER');
  });

  it('up() chèn khối, hạng mục, góc chụp kiểu idempotent; không góc nào bắt buộc', async () => {
    const { runner, query } = makeRunner();
    await new SeedVehicleCheckTemplatesGarage20261203160100().up(runner);
    const calls = callsOf(query);
    const itemCount = SECTIONS.reduce((n, s) => n + s.items.length, 0);

    expect(calls).toHaveLength(
      SECTIONS.length + itemCount + PHOTO_ANGLES.length,
    );
    expect(
      calls.every(
        ([sql]) =>
          sql.includes('WHERE NOT EXISTS') || sql.includes('AND NOT EXISTS'),
      ),
    ).toBe(true);

    const roots = calls.filter(([, params]) => params?.[0] === 'SECTION');
    expect(roots[0][1]).toEqual([
      'SECTION',
      'INTERIOR',
      'Kiểm tra nội thất',
      'OK_NG',
      true,
      false,
      10,
    ]);

    const angles = calls.filter(([, params]) => params?.[0] === 'PHOTO_ANGLE');
    expect(angles).toHaveLength(PHOTO_ANGLES.length);
    expect(angles.every(([, params]) => params?.[5] === false)).toBe(true);

    const item = calls.find(([, params]) => params?.[1] === 'WHEEL_FRONT_LEFT');
    expect(item?.[1]).toEqual([
      'EXTERIOR_LEFT_FRONT',
      'WHEEL_FRONT_LEFT',
      'Bánh xe trước trái (lốp, mâm xe, vòi xe)',
      null,
      2,
    ]);
  });

  it('down() xóa hạng mục trước rồi tới khối và góc chụp, chỉ dòng hệ thống', async () => {
    const { runner, query } = makeRunner();
    await new SeedVehicleCheckTemplatesGarage20261203160100().down(runner);
    const sql = callsOf(query).map(([s]) => s);

    expect(sql).toHaveLength(2);
    expect(sql[0]).toContain(`"kind" = 'ITEM'`);
    expect(sql[1]).toContain(`"kind" IN ('SECTION', 'PHOTO_ANGLE')`);
    expect(sql.every((s) => s.includes('"is_system" = true'))).toBe(true);
  });
});
