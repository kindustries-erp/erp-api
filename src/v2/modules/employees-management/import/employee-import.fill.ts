import { EmployeeManagement } from '../entities/employee-management.entity';
import { assertEmployeeDates } from '../helpers/employee-dates.rules';

/** Nhóm tài khoản ngân hàng: chỉ điền cả nhóm khi DB chưa có tài khoản nào. */
const BANK_KEYS = [
  'bankId',
  'bankAccountNumber',
  'bankAccountName',
  'bankBranch',
] as const;
const DATE_KEYS = ['birthDate', 'startDate', 'leaveDate'] as const;
/** Xử lý riêng, không đi qua vòng điền ô đơn. */
const SPECIAL_KEYS = new Set<string>([
  'status',
  'leaveDate',
  'branchIds',
  ...BANK_KEYS,
]);

type Fields = Partial<EmployeeManagement>;

const isEmpty = (v: unknown): boolean =>
  v === null ||
  v === undefined ||
  v === '' ||
  (Array.isArray(v) && v.length === 0);

/**
 * Cập nhật nhân viên đã có từ một dòng import: **không ghi đè giá trị đang có trong DB**, chỉ điền ô đang trống.
 * - `status` giữ nguyên; `leaveDate` chỉ điền khi nhân viên đang INACTIVE và chưa có ngày nghỉ.
 * - `branchIds` chỉ điền khi nhân viên chưa có chi nhánh nào.
 * - Tài khoản ngân hàng điền cả nhóm khi DB chưa có ngân hàng lẫn số tài khoản.
 * - Ngày điền vào làm sai quy tắc ngày của module thì bỏ phần ngày vừa điền.
 * - `extra_data` chỉ thêm khóa chưa có.
 * Trả về `true` khi có ít nhất một ô được điền.
 */
export function fillEmptyEmployeeFields(
  entity: EmployeeManagement,
  fields: Fields,
  extraData: Record<string, unknown>,
  now = new Date(),
): boolean {
  const target = entity as unknown as Record<string, unknown>;
  const filled: string[] = [];
  const fill = (key: string, value: unknown) => {
    if (isEmpty(value) || !isEmpty(target[key])) return;
    target[key] = value;
    filled.push(key);
  };

  for (const [key, value] of Object.entries(fields)) {
    if (!SPECIAL_KEYS.has(key)) fill(key, value);
  }
  if (entity.status === 'INACTIVE') fill('leaveDate', fields.leaveDate);
  fill('branchIds', fields.branchIds);
  if (isEmpty(entity.bankId) && isEmpty(entity.bankAccountNumber)) {
    if (!isEmpty(fields.bankId) && !isEmpty(fields.bankAccountNumber)) {
      for (const key of BANK_KEYS) fill(key, fields[key]);
    }
  }

  const filledDates = DATE_KEYS.filter((k) => filled.includes(k));
  if (filledDates.length) {
    try {
      assertEmployeeDates(
        {
          birthDate: entity.birthDate,
          startDate: entity.startDate,
          leaveDate: entity.leaveDate,
        },
        now,
      );
    } catch {
      for (const key of filledDates) {
        target[key] = null;
        filled.splice(filled.indexOf(key), 1);
      }
    }
  }

  const current = entity.extraData ?? {};
  const added = Object.entries(extraData).filter(([k]) => !(k in current));
  if (added.length) {
    entity.extraData = { ...current, ...Object.fromEntries(added) };
  }
  return filled.length > 0 || added.length > 0;
}
