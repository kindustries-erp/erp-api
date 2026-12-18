import {
  ImportErrorCode,
  ImportParsedRow,
  ImportPreview,
  ImportRowError,
  parseImportDate,
  stripVietnamese,
} from '@/v2/core/engines/xlsx';

import { EmployeeManagement } from '../entities/employee-management.entity';
import { assertEmployeeDates } from '../helpers/employee-dates.rules';
import { employmentTypeLabel } from '../helpers/employee-org.catalog';
import { maskNationalId } from '../helpers/national-id.helper';
import { BankLookup, resolveImportBankAccount } from './employee-import.bank';
import { resolveImportOrg } from './employee-import.org';
import { EmployeeImportRow } from './employee-import.schema';

export type EmployeeImportStatus = 'ACTIVE' | 'INACTIVE';

/** Chi nhánh tra theo mã viết hoa (`ĐT`, `LVL`...). */
export type BranchCodeMap = ReadonlyMap<string, string>;

export interface EmployeeImportPlan {
  /** Cột ghi vào `employees_management` (không gồm `employeeCode`, `extraData`). */
  fields: Partial<EmployeeManagement>;
  extraData: Record<string, unknown>;
  /** Lỗi (chặn) và cảnh báo nghiệp vụ của dòng. */
  issues: ImportRowError[];
}

const normalized = (text: string | null): string =>
  stripVietnamese(text ?? '')
    .trim()
    .toLowerCase();

/** "Đang làm" → ACTIVE; "Đã nghỉ…"/"Nghỉ…" → INACTIVE; trống thì suy từ ngày nghỉ. */
export function resolveImportStatus(
  statusText: string | null,
  leaveDate: Date | null,
): { status: EmployeeImportStatus; recognized: boolean } {
  const text = normalized(statusText);
  if (text.startsWith('dang lam'))
    return { status: 'ACTIVE', recognized: true };
  if (text.startsWith('da nghi') || text.startsWith('nghi')) {
    return { status: 'INACTIVE', recognized: true };
  }
  return {
    status: leaveDate ? 'INACTIVE' : 'ACTIVE',
    recognized: text === '',
  };
}

/** Ngày nghỉ ghi trong ngoặc của cột Tình trạng, ví dụ `Đã nghỉ (30/06/2026)`. */
export function leaveDateFromStatus(statusText: string | null): Date | null {
  const match = /\((\d{1,2}\/\d{1,2}\/\d{2,4})\)/.exec(statusText ?? '');
  return match ? parseImportDate(match[1]) : null;
}

const compact = <T extends Record<string, unknown>>(obj: T): Partial<T> =>
  Object.fromEntries(
    Object.entries(obj).filter(
      ([, v]) => v !== null && v !== undefined && v !== '',
    ),
  ) as Partial<T>;

function issue(
  row: number,
  column: string,
  key: keyof EmployeeImportRow,
  message: string,
  severity: 'error' | 'warning',
): ImportRowError {
  return {
    row,
    column,
    key,
    code: ImportErrorCode.BUSINESS,
    message: `Dòng ${row}, cột "${column}": ${message}`,
    severity,
  };
}

/** Một ô "Nơi làm việc" có thể ghi nhiều mã (`LVL/ĐT`, `LVL, ĐT`, `LVL; ĐT`). */
export function splitBranchCodes(text: string | null): string[] {
  return [
    ...new Set(
      (text ?? '')
        .split(/[/,;]/)
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean),
    ),
  ];
}

/** `extra_data` của nhân viên import: các cột chưa có cột riêng trong bảng. */
export function buildImportExtraData(
  parsed: ImportParsedRow<EmployeeImportRow>,
  extraRaw: Record<string, string> = {},
  now = new Date(),
): Record<string, unknown> {
  const d = parsed.data;
  const contracts = compact({
    apprenticeship: d.contractApprenticeship,
    probation: d.contractProbation,
    labor: d.contractLabor,
  });
  const importRaw = compact({ ...(parsed.invalid ?? {}), ...extraRaw });
  return compact({
    gender: d.gender,
    socialInsuranceNo: d.socialInsuranceNo,
    contracts: Object.keys(contracts).length ? contracts : null,
    documentFiles: d.documentFiles,
    missingDocuments: d.missingDocuments,
    statusText: d.statusText,
    importRaw: Object.keys(importRaw).length ? importRaw : null,
    importedAt: now.toISOString(),
  });
}

/**
 * Lập kế hoạch ghi cho một dòng (hàm thuần, dùng chung cho xem trước và commit):
 * trạng thái, ngày nghỉ (lấy từ cột Tình trạng khi trống), các chi nhánh theo mã (nhiều mã ngăn bởi / , ;),
 * phòng ban, hình thức làm việc, tài khoản ngân hàng (khớp danh mục), quy tắc ngày của module. Chi nhánh/ngân hàng không khớp → cảnh báo;
 * vi phạm ngày → lỗi.
 */
export function planEmployeeRow(
  parsed: ImportParsedRow<EmployeeImportRow>,
  branches: BranchCodeMap,
  now = new Date(),
  banks: BankLookup = new Map(),
): EmployeeImportPlan {
  const d = parsed.data;
  const row = parsed.rowNumber;
  const issues: ImportRowError[] = [];
  const extraRaw: Record<string, string> = {};

  const leaveDate = d.leaveDate ?? leaveDateFromStatus(d.statusText);
  const { status, recognized } = resolveImportStatus(d.statusText, leaveDate);
  if (!recognized) {
    issues.push(
      issue(
        row,
        'Tình trạng',
        'statusText',
        `không nhận ra "${d.statusText}", tạm đặt ${status}`,
        'warning',
      ),
    );
  }

  const branchIds: string[] = [];
  const unknownCodes: string[] = [];
  for (const code of splitBranchCodes(d.branchCode)) {
    const id = branches.get(code);
    if (id) {
      if (!branchIds.includes(id)) branchIds.push(id);
    } else {
      unknownCodes.push(code);
    }
  }
  if (unknownCodes.length) {
    extraRaw.branchCode = d.branchCode ?? '';
    issues.push(
      issue(
        row,
        'Nơi làm việc',
        'branchCode',
        `không có chi nhánh mã "${unknownCodes.join('", "')}", đã bỏ qua mã này`,
        'warning',
      ),
    );
  }

  try {
    assertEmployeeDates(
      { birthDate: d.birthDate, startDate: d.startDate, leaveDate },
      now,
    );
  } catch (error) {
    // Ngày sinh ở tương lai → sửa ô ngày sinh; còn lại (nghỉ trước vào làm) → sửa ô ngày nghỉ
    const birth = Boolean(d.birthDate && d.birthDate.getTime() > now.getTime());
    issues.push(
      issue(
        row,
        birth ? 'Ngày sinh' : 'Ngày nghỉ việc',
        birth ? 'birthDate' : 'leaveDate',
        (error as Error).message,
        'error',
      ),
    );
  }

  const fields = compact({
    fullName: d.fullName,
    nationalId: d.nationalId,
    birthDate: d.birthDate,
    startDate: d.startDate,
    leaveDate,
    jobTitle: d.jobTitle,
    phone: d.phone,
    email: d.email,
    notes: d.notes,
  }) as Partial<EmployeeManagement>;
  fields.status = status;
  // Chỉ ghi chi nhánh khi file có mã khớp; ô trống/không khớp thì giữ chi nhánh cũ khi cập nhật
  if (branchIds.length) fields.branchIds = branchIds;
  const org = resolveImportOrg(row, d);
  Object.assign(fields, org.fields);
  Object.assign(extraRaw, org.extraRaw);
  issues.push(...org.issues);
  const bank = resolveImportBankAccount(row, d, banks);
  Object.assign(fields, bank.fields);
  Object.assign(extraRaw, bank.extraRaw);
  issues.push(...bank.issues);

  return {
    fields,
    extraData: buildImportExtraData(parsed, extraRaw, now),
    issues,
  };
}

export interface EmployeeImportPreviewRow {
  rowNumber: number;
  employeeCode: string | null;
  fullName: string;
  nationalIdMasked: string | null;
  branchCode: string | null;
  jobTitle: string | null;
  /** Hình thức đã nhận ra (ô "Hình thức làm việc" hoặc đoán từ chức vụ), cùng logic khi ghi */
  employmentType: string | null;
  employmentTypeLabel: string | null;
  startDate: Date | null;
  statusText: string | null;
}

/**
 * Response xem trước: dòng hợp lệ che CCCD, bỏ `invalid`. `issueRows` giữ giá trị thô của dòng lỗi/cảnh báo
 * (dữ liệu chính người dùng vừa upload, endpoint cần quyền tạo + sửa nhân viên) để sửa trên giao diện.
 */
export function toImportPreviewResponse(
  preview: ImportPreview<EmployeeImportRow>,
) {
  return {
    dryRun: preview.dryRun,
    totalRows: preview.totalRows,
    validCount: preview.validCount,
    errorCount: preview.errorCount,
    warningCount: preview.warningCount,
    summary: preview.summary ?? {},
    errors: preview.errors,
    warnings: preview.warnings,
    // Giá trị thô (gồm CCCD đầy đủ) chỉ của dòng lỗi/cảnh báo, để người import sửa ngay trên giao diện
    issueRows: preview.issueRows,
    skippedRows: preview.skippedRows,
    rows: preview.rows.map((r): EmployeeImportPreviewRow => {
      const employmentType =
        resolveImportOrg(r.rowNumber, r.data).fields.employmentType ?? null;
      return {
        rowNumber: r.rowNumber,
        employeeCode: r.data.employeeCode,
        fullName: r.data.fullName,
        nationalIdMasked: maskNationalId(r.data.nationalId) ?? null,
        branchCode: r.data.branchCode,
        jobTitle: r.data.jobTitle,
        employmentType,
        employmentTypeLabel: employmentTypeLabel(employmentType) ?? null,
        startDate: r.data.startDate,
        statusText: r.data.statusText,
      };
    }),
  };
}
