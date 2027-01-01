import type { ItemKind, TaxMethod } from '@/v2/core/engines/payroll';
import {
  type ImportColumnDef,
  ImportErrorCode,
  type ImportPreview,
  type ImportRowError,
} from '@/v2/core/engines/xlsx';
import { MAX_AMOUNT } from '../dto/payroll.dto';
import type { PayrollActor } from '../payroll.types';

export interface PayrollImportCtx {
  month: string;
  branchId: string;
  actor: PayrollActor;
}

export interface PayrollImportResult {
  dryRun: boolean;
  totalRows: number;
  errorCount: number;
  warningCount: number;
  errors: ImportRowError[];
  warnings: ImportRowError[];
  employees: number;
}

interface PersonRow {
  employeeCode: string;
  fullName: string | null;
}

export const personColumns = <T extends PersonRow>(): ImportColumnDef<T>[] =>
  [
    {
      key: 'employeeCode',
      header: 'Mã nhân viên',
      aliases: ['Mã NV', 'MSNV'],
      type: 'string',
      required: true,
      maxLength: 64,
      transform: (v: unknown) =>
        typeof v === 'string' ? v.trim().toUpperCase() : v,
    },
    {
      key: 'fullName',
      header: 'Họ và tên',
      aliases: ['Họ tên', 'Tên nhân viên'],
      type: 'string',
      width: 28,
    },
  ] as ImportColumnDef<T>[];

export const moneyColumn = <T extends object>(
  key: keyof T & string,
  header: string,
  aliases: string[] = [],
): ImportColumnDef<T> => ({
  key,
  header,
  aliases,
  type: 'number',
  min: 0,
  max: MAX_AMOUNT,
  width: 18,
  validate: (v) =>
    v === null || Number.isInteger(v) ? null : 'phải là số đồng tròn',
});

export const unknownPerson = (
  row: number,
  code: string,
  reason: string,
): ImportRowError => ({
  row,
  key: 'employeeCode',
  column: 'Mã nhân viên',
  code: ImportErrorCode.BUSINESS,
  message: `${code} ${reason}, dòng này sẽ không được nạp`,
  severity: 'warning',
});

/** Không trả lại giá trị từng dòng: chỉ số dòng, lỗi và cảnh báo. */
export const importResult = (
  preview: ImportPreview<object>,
): PayrollImportResult => ({
  dryRun: preview.dryRun,
  totalRows: preview.totalRows,
  errorCount: preview.errorCount,
  warningCount: preview.warningCount,
  errors: preview.errors,
  warnings: preview.warnings,
  employees: preview.summary?.employees ?? 0,
});

export const ITEM_LABEL: Record<ItemKind, string> = {
  COMMISSION: 'Hoa hồng',
  PIECEWORK: 'Khoán',
  BONUS: 'Thưởng',
  THIRTEENTH: 'Tháng 13',
  OTHER_INCOME: 'Thu nhập khác',
  PENALTY: 'Phạt',
  ADVANCE: 'Tạm ứng',
  OTHER_DEDUCTION: 'Trừ khác',
};

export const TAX_LABEL: Record<TaxMethod, string> = {
  PROGRESSIVE: 'Lũy tiến',
  FLAT: 'Khấu trừ thẳng',
  NONE: 'Không khấu trừ',
};
