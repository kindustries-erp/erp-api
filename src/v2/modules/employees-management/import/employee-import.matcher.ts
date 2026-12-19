import {
  ImportErrorCode,
  ImportParsedRow,
  ImportRowError,
} from '@/v2/core/engines/xlsx';

import { EmployeeImportRow } from './employee-import.schema';

/** Nhân viên đã có (chưa xóa mềm) dùng để khớp dòng import. */
export interface ExistingEmployeeRef {
  id: string;
  employeeCode: string;
  nationalId: string | null;
}

export interface EmployeeImportMatch {
  /** Nhân viên sẽ được cập nhật; không có thì tạo mới. */
  target: ExistingEmployeeRef | null;
}

export interface EmployeeImportMatchResult {
  matches: Map<number, EmployeeImportMatch>;
  errors: ImportRowError[];
}

const codeKey = (code: string) => code.trim().toLowerCase();

function codeError(row: number, message: string): ImportRowError {
  return {
    row,
    column: 'Mã nhân viên',
    key: 'employeeCode',
    code: ImportErrorCode.BUSINESS,
    message: `Dòng ${row}, cột "Mã nhân viên": ${message}`,
    severity: 'error',
  };
}

/**
 * Khớp từng dòng với nhân viên đã có: theo CCCD trước, không có CCCD thì theo mã nhân viên.
 * Lỗi khi mã trong file trùng nhau, hoặc mã đã thuộc về một nhân viên khác người được khớp
 * theo CCCD. Dòng không có CCCD và mã luôn tạo mới (không khớp theo tên vì dễ trùng tên).
 */
export function matchExistingEmployees(
  rows: ImportParsedRow<EmployeeImportRow>[],
  existing: ExistingEmployeeRef[],
): EmployeeImportMatchResult {
  const byNationalId = new Map(
    existing
      .filter((e) => e.nationalId)
      .map((e) => [e.nationalId as string, e]),
  );
  const byCode = new Map(existing.map((e) => [codeKey(e.employeeCode), e]));
  const seenCodes = new Map<string, number>();
  const matches = new Map<number, EmployeeImportMatch>();
  const errors: ImportRowError[] = [];

  for (const { rowNumber, data } of rows) {
    const code = data.employeeCode ? codeKey(data.employeeCode) : null;
    if (code) {
      const first = seenCodes.get(code);
      if (first !== undefined) {
        errors.push(codeError(rowNumber, `trùng mã với dòng ${first}`));
        continue;
      }
      seenCodes.set(code, rowNumber);
    }

    const byId = data.nationalId
      ? byNationalId.get(data.nationalId)
      : undefined;
    const byCodeHit = code ? byCode.get(code) : undefined;
    if (byId && byCodeHit && byCodeHit.id !== byId.id) {
      errors.push(
        codeError(
          rowNumber,
          `mã "${data.employeeCode}" đang thuộc nhân viên khác người có CCCD này`,
        ),
      );
      continue;
    }
    if (!byId && byCodeHit && data.nationalId && byCodeHit.nationalId) {
      errors.push(
        codeError(
          rowNumber,
          `mã "${data.employeeCode}" đang thuộc nhân viên có CCCD khác`,
        ),
      );
      continue;
    }
    matches.set(rowNumber, { target: byId ?? byCodeHit ?? null });
  }
  return { matches, errors };
}
