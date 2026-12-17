import type { EmployeeManagement } from '@/v2/modules/employees-management/entities/employee-management.entity';
import type { UsersManagement } from '../entities/users-management.entity';
import { resolveEffectiveUserProfile } from './user-profile-override.helper';

const employee = {
  fullName: 'Nhân viên test 1',
  phone: '0900000001',
  notes: null,
  department: 'BOARD',
} as unknown as EmployeeManagement;

const user = (
  fields: Partial<UsersManagement> & { overrides?: Record<string, true> },
) =>
  ({
    fullName: null,
    phone: null,
    notes: null,
    overrides: {},
    ...fields,
  }) as unknown as UsersManagement;

describe('resolveEffectiveUserProfile', () => {
  it('field chưa sửa riêng lấy theo nhân viên dù tài khoản còn giá trị cũ', () => {
    const res = resolveEffectiveUserProfile(
      user({ fullName: 'Tên cũ', phone: '0999' }),
      employee,
    );
    expect(res.fullName).toBe('Nhân viên test 1');
    expect(res.phone).toBe('0900000001');
    expect(res.overriddenFields).toEqual([]);
  });

  it('field có dấu ghi đè giữ giá trị riêng của tài khoản', () => {
    const res = resolveEffectiveUserProfile(
      user({
        fullName: 'Admin Nguyễn',
        notes: 'ABC',
        overrides: { fullName: true, notes: true },
      }),
      employee,
    );
    expect(res.fullName).toBe('Admin Nguyễn');
    expect(res.notes).toBe('ABC');
    expect(res.phone).toBe('0900000001');
    expect(res.overriddenFields.sort()).toEqual(['fullName', 'notes']);
  });

  it('nhân viên để trống thì dùng giá trị của tài khoản làm dự phòng', () => {
    const res = resolveEffectiveUserProfile(
      user({ notes: 'Ghi chú' }),
      employee,
    );
    expect(res.notes).toBe('Ghi chú');
  });

  it('chưa liên kết nhân viên: dùng giá trị của tài khoản, phòng ban null', () => {
    const res = resolveEffectiveUserProfile(user({ fullName: 'An' }), null);
    expect(res.fullName).toBe('An');
    expect(res.department).toBeNull();
  });
});
