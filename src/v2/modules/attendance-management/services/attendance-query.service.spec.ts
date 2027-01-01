import type { DataSource } from 'typeorm';
import { AttendanceQueryService } from './attendance-query.service';

type Row = Record<string, unknown>;

/** DB giả: nhân viên e1 làm ở cả hai chi nhánh, e2 chỉ ở một chi nhánh. */
function setup(branches: Row[]) {
  const query = jest.fn((text: string, params: unknown[] = []) => {
    if (text.includes('cardinality(branch_ids) = 0'))
      return Promise.resolve([{ count: 3 }]);
    if (text.includes('FROM employees_management e'))
      return Promise.resolve(
        params.includes('dt')
          ? [
              { employeeId: 'e1', fullName: 'An' },
              { employeeId: 'e2', fullName: 'Bình' },
            ]
          : [{ employeeId: 'e1', fullName: 'An' }],
      );
    if (text.includes('FROM branches_management'))
      return Promise.resolve(branches);
    return Promise.resolve([]);
  });
  const manager = { query, findOne: jest.fn(() => Promise.resolve(null)) };
  return new AttendanceQueryService({ manager } as unknown as DataSource);
}
const dt = { id: 'dt', code: 'ĐT', name: 'Đào Trí' };
const lvl = { id: 'lvl', code: 'LVL', name: 'Lê Văn Lương' };

describe('AttendanceQueryService', () => {
  it('tổng hợp: người làm hai chi nhánh chỉ đếm một lần, kèm số chưa gán chi nhánh', async () => {
    const result = await setup([dt, lvl]).overview('2027-01');
    expect(result.employeeTotal).toBe(2);
    expect(result.unassigned).toBe(3);
    expect(result.branches.map((b) => b.employeeCount)).toEqual([2, 1]);
  });

  it('xem riêng một chi nhánh thì không báo số chưa gán của cả công ty', async () => {
    const result = await setup([dt]).overview('2027-01', 'dt');
    expect(result.unassigned).toBe(0);
  });

  it('chi nhánh không tồn tại thì báo lỗi, tháng trước 01/2027 bị từ chối', async () => {
    await expect(setup([]).grid('2027-01', 'x')).rejects.toThrow(
      'Không tìm thấy chi nhánh',
    );
    await expect(setup([dt]).grid('2026-12', 'dt')).rejects.toThrow(
      'Hệ thống chấm công từ tháng 01/2027',
    );
  });
});
