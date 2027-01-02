import { RBAC_BRANCH_SCOPED_KEY } from '@/auth/decorators/branch-scoped.decorator';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { AttendanceController } from './attendance.controller';

const setup = () => {
  const query = { overview: jest.fn(), grid: jest.fn() };
  const command = { saveCells: jest.fn(), lock: jest.fn() };
  const importer = { import: jest.fn() };
  const controller = new AttendanceController(
    query as never,
    command as never,
    importer as never,
  );
  return { controller, query, command, importer };
};
const req = { user: { sub: 'u1' } };

describe('AttendanceController', () => {
  it('khai phạm vi chi nhánh cho bản ghi và tham số lọc', () => {
    expect(
      Reflect.getMetadata(RBAC_BRANCH_SCOPED_KEY, AttendanceController),
    ).toEqual({
      record: { table: 'attendance_sheets_management' },
      queryParam: 'branchId',
    });
  });

  it.each([
    ['overview', 'read'],
    ['grid', 'read'],
    ['template', 'read'],
    ['saveCells', 'update'],
    ['setStandardDays', 'update'],
    ['import', 'update'],
    ['lock', 'approve'],
    ['reopen', 'approve'],
  ] as const)('%s cần quyền attendance:%s', (method, action) => {
    expect(
      Reflect.getMetadata(
        RBAC_PERMISSIONS_KEY,
        AttendanceController.prototype[method],
      ),
    ).toEqual([{ resource: 'attendance', action }]);
  });

  it('chi nhánh lấy từ yêu cầu, không có thì lấy chi nhánh đang chọn', () => {
    const { controller, query, command } = setup();
    controller.grid({ period: '2027-01' }, 'dt');
    expect(query.grid).toHaveBeenCalledWith('2027-01', 'dt');
    controller.lock({ period: '2027-01', branchId: 'pq' }, 'dt', req);
    expect(command.lock).toHaveBeenCalledWith('2027-01', 'pq', 'u1');
  });

  it('thiếu chi nhánh hoặc thiếu file thì báo 400', () => {
    const { controller } = setup();
    expect(() => controller.grid({ period: '2027-01' })).toThrow(
      'Hãy chọn chi nhánh',
    );
    expect(() =>
      controller.import(undefined, { period: '2027-01' }, 'dt', req),
    ).toThrow('Vui lòng chọn file');
  });
});
