import { ImportErrorCode, ImportRowError } from '@/v2/core/engines/xlsx';

import type { EmployeeManagement } from '../entities/employee-management.entity';
import {
  detectEmploymentTypeFromTitle,
  resolveDepartment,
  resolveEmploymentType,
} from '../helpers/employee-org.catalog';
import type { EmployeeImportRow } from './employee-import.schema';

/** File không ghi hình thức và chức vụ không có chữ học việc / thử việc → coi là chính thức */
export const DEFAULT_EMPLOYMENT_TYPE = 'OFFICIAL';

function warn(
  row: number,
  column: string,
  key: keyof EmployeeImportRow,
  message: string,
): ImportRowError {
  return {
    row,
    column,
    key,
    code: ImportErrorCode.BUSINESS,
    message: `Dòng ${row}, cột "${column}": ${message}`,
    severity: 'warning',
  };
}

/**
 * Phòng ban và hình thức làm việc của một dòng (hàm thuần), khớp danh mục cố định.
 * Không khớp → cảnh báo, để trống, giữ giá trị gốc vào importRaw. Ô hình thức trống thì đoán từ chức danh
 * ("HỌC VIỆC CVDV" → Học việc), không có chữ học việc / thử việc thì mặc định Chính thức.
 * Chức danh giữ nguyên chữ tự do.
 */
export function resolveImportOrg(
  row: number,
  d: Pick<EmployeeImportRow, 'department' | 'employmentType' | 'jobTitle'>,
): {
  fields: Pick<Partial<EmployeeManagement>, 'department' | 'employmentType'>;
  extraRaw: Record<string, string>;
  issues: ImportRowError[];
} {
  const fields: Pick<
    Partial<EmployeeManagement>,
    'department' | 'employmentType'
  > = {};
  const extraRaw: Record<string, string> = {};
  const issues: ImportRowError[] = [];

  if (d.department) {
    const code = resolveDepartment(d.department);
    if (code) {
      fields.department = code;
    } else {
      extraRaw.department = d.department;
      issues.push(
        warn(
          row,
          'Phòng ban',
          'department',
          `không có phòng ban "${d.department}" trong danh mục, đã để trống`,
        ),
      );
    }
  }

  const type = d.employmentType
    ? resolveEmploymentType(d.employmentType)
    : (detectEmploymentTypeFromTitle(d.jobTitle) ?? DEFAULT_EMPLOYMENT_TYPE);
  if (type) {
    fields.employmentType = type;
  } else if (d.employmentType) {
    extraRaw.employmentType = d.employmentType;
    issues.push(
      warn(
        row,
        'Hình thức làm việc',
        'employmentType',
        `không nhận ra "${d.employmentType}" (Học việc / Thử việc / Chính thức), đã để trống`,
      ),
    );
  }

  return { fields, extraRaw, issues };
}
