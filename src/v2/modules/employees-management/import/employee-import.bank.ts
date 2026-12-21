import {
  ImportErrorCode,
  ImportRowError,
  stripVietnamese,
} from '@/v2/core/engines/xlsx';

import type { EmployeeManagement } from '../entities/employee-management.entity';
import type { EmployeeImportRow } from './employee-import.schema';

/** Ngân hàng trong danh mục dùng để khớp ô "Ngân hàng" của file import */
export interface ImportBankRow {
  id: string;
  code: string;
  short_name: string;
  name: string;
  aliases: unknown;
}

/** Tra ngân hàng theo khóa đã chuẩn hóa (mã, tên viết tắt, tên đầy đủ, alias) → id */
export type BankLookup = ReadonlyMap<string, string>;

/** Khóa so khớp: bỏ dấu, chữ thường, bỏ mọi ký tự không phải chữ/số ("MB Bank" = "mbbank") */
export const bankKey = (text: string): string =>
  stripVietnamese(text)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

export function buildBankLookup(rows: ImportBankRow[]): BankLookup {
  const map = new Map<string, string>();
  for (const r of rows) {
    const aliases = Array.isArray(r.aliases) ? (r.aliases as unknown[]) : [];
    for (const label of [r.code, r.short_name, r.name, ...aliases]) {
      if (typeof label !== 'string') continue;
      const key = bankKey(label);
      if (key && !map.has(key)) map.set(key, r.id);
    }
  }
  return map;
}

function warn(
  row: number,
  column: string,
  key: string,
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
 * Tài khoản nhận lương của một dòng (hàm thuần). Chỉ ghi khi có đủ ngân hàng khớp danh mục và
 * số tài khoản; thiếu một trong hai thì cảnh báo, để trống tài khoản, giữ giá trị gốc vào importRaw.
 */
export function resolveImportBankAccount(
  row: number,
  d: Pick<
    EmployeeImportRow,
    'bankName' | 'bankAccountNumber' | 'bankAccountName' | 'bankBranch'
  >,
  banks: BankLookup,
): {
  fields: Partial<EmployeeManagement>;
  issues: ImportRowError[];
  extraRaw: Record<string, string>;
} {
  const issues: ImportRowError[] = [];
  const extraRaw: Record<string, string> = {};
  if (!d.bankName && !d.bankAccountNumber)
    return { fields: {}, issues, extraRaw };

  const bankId = d.bankName ? (banks.get(bankKey(d.bankName)) ?? null) : null;
  if (d.bankName && !bankId) {
    extraRaw.bankName = d.bankName;
    issues.push(
      warn(
        row,
        'Ngân hàng',
        'bankName',
        `không có ngân hàng "${d.bankName}" trong danh mục, đã để trống tài khoản`,
      ),
    );
  } else if (!d.bankName) {
    issues.push(
      warn(
        row,
        'Ngân hàng',
        'bankName',
        'có số tài khoản nhưng chưa ghi ngân hàng, đã để trống tài khoản',
      ),
    );
  } else if (!d.bankAccountNumber) {
    issues.push(
      warn(
        row,
        'Số tài khoản',
        'bankAccountNumber',
        'có ngân hàng nhưng thiếu số tài khoản, đã để trống tài khoản',
      ),
    );
  }
  if (!bankId || !d.bankAccountNumber) {
    if (d.bankAccountNumber) extraRaw.bankAccountNumber = d.bankAccountNumber;
    return { fields: {}, issues, extraRaw };
  }

  const fields: Partial<EmployeeManagement> = {
    bankId,
    bankAccountNumber: d.bankAccountNumber,
  };
  if (d.bankAccountName) fields.bankAccountName = d.bankAccountName;
  if (d.bankBranch) fields.bankBranch = d.bankBranch;
  return { fields, issues, extraRaw };
}
