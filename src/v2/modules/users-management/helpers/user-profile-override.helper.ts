import {
  hasOverride,
  markOverrides,
  overriddenFields,
  toSnapshotValue,
  type OverrideMap,
} from '@/v2/core/engines/link-override';
import type { EmployeeManagement } from '@/v2/modules/employees-management/entities/employee-management.entity';
import type { UsersManagement } from '../entities/users-management.entity';

export const USER_PROFILE_TRACKED_KEYS = new Set<string>([
  'fullName',
  'phone',
  'notes',
]);

export interface UserProfileFields {
  fullName: string | null;
  phone: string | null;
  notes: string | null;
}

export function toEmployeeProfileSnapshot(
  employee: EmployeeManagement | null,
): Record<string, unknown> {
  if (!employee) return {};
  return {
    fullName: toSnapshotValue(employee.fullName),
    phone: toSnapshotValue(employee.phone),
    notes: toSnapshotValue(employee.notes),
  };
}

export function applyUserProfileOverride(
  user: UsersManagement,
  patch: Partial<UserProfileFields>,
  employee: EmployeeManagement | null,
): void {
  const snapshot = toEmployeeProfileSnapshot(employee);
  const fields: Record<string, unknown> = {};
  if (patch.fullName !== undefined) {
    user.fullName = patch.fullName?.trim() || null;
    fields.fullName = user.fullName;
  }
  if (patch.phone !== undefined) {
    user.phone = patch.phone?.trim() || null;
    fields.phone = user.phone;
  }
  if (patch.notes !== undefined) {
    user.notes = patch.notes?.trim() || null;
    fields.notes = user.notes;
  }
  if (employee) user.sourceSnapshot = snapshot;
  user.overrides = markOverrides(
    fields,
    employee ? snapshot : (user.sourceSnapshot ?? {}),
    (user.overrides ?? {}) as OverrideMap,
    USER_PROFILE_TRACKED_KEYS,
  );
}

export function resolveEffectiveUserProfile(
  user: UsersManagement,
  employee: EmployeeManagement | null,
): UserProfileFields & {
  department: string | null;
  overriddenFields: string[];
} {
  const overrides = (user.overrides ?? {}) as OverrideMap;
  // Field đã sửa riêng (có dấu ghi đè) hoặc chưa liên kết nhân viên: dùng giá trị của tài khoản.
  // Field chưa sửa riêng: lấy theo nhân viên (nguồn), tài khoản chỉ là dự phòng khi nhân viên để trống.
  const pick = (key: keyof UserProfileFields): string | null => {
    if (hasOverride(overrides, key) || !employee) {
      return user[key] ?? employee?.[key] ?? null;
    }
    return employee[key] ?? user[key] ?? null;
  };
  return {
    fullName: pick('fullName'),
    phone: pick('phone'),
    notes: pick('notes'),
    department: employee?.department ?? null,
    overriddenFields: overriddenFields(overrides),
  };
}
