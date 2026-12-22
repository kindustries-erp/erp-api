import { stripVietnamese } from '@/v2/core/engines/xlsx';

/**
 * Danh mục cố định trong code: phòng ban và hình thức làm việc của nhân viên.
 * Cột `department` / `employment_type` lưu **mã**; nhãn lấy từ đây (đổi nhãn không cần sửa dữ liệu).
 * Chức danh (`job_title`) vẫn là chữ tự do.
 */
export interface EmployeeCatalogItem {
  code: string;
  label: string;
}

interface CatalogEntry extends EmployeeCatalogItem {
  /** Cách ghi khác hay gặp trong file Excel (khớp không phân biệt dấu, hoa thường). */
  aliases: readonly string[];
}

const DEPARTMENTS: readonly CatalogEntry[] = [
  { code: 'BOARD', label: 'Ban Giám đốc', aliases: ['BGĐ', 'Ban giám đốc'] },
  { code: 'SALES', label: 'Kinh doanh', aliases: ['KD'] },
  { code: 'SERVICE', label: 'Dịch vụ', aliases: ['DV'] },
  {
    code: 'GENERAL_REPAIR',
    label: 'Xưởng sửa chữa chung',
    aliases: ['SCC', 'Sửa chữa chung', 'Xưởng SCC'],
  },
  {
    code: 'BODY_PAINT',
    label: 'Xưởng Đồng – Sơn',
    aliases: ['Đồng sơn', 'Đồng – Sơn', 'Xưởng đồng sơn'],
  },
  { code: 'EV', label: 'Xe máy điện', aliases: ['XMĐ'] },
  {
    code: 'WAREHOUSE',
    label: 'Kho – Phụ tùng',
    aliases: ['Kho', 'Phụ tùng', 'Kho phụ tùng'],
  },
  { code: 'ACCOUNTING', label: 'Kế toán', aliases: ['KT'] },
  {
    code: 'HR_ADMIN',
    label: 'Hành chính – Nhân sự',
    aliases: ['HCNS', 'Hành chính nhân sự', 'Nhân sự', 'Hành chính'],
  },
  {
    code: 'MARKETING',
    label: 'Marketing – Media',
    aliases: ['Marketing', 'Media', 'MKT'],
  },
  { code: 'IT', label: 'Công nghệ thông tin', aliases: ['CNTT'] },
];

const EMPLOYMENT_TYPES: readonly CatalogEntry[] = [
  { code: 'APPRENTICE', label: 'Học việc', aliases: ['HV'] },
  { code: 'PROBATION', label: 'Thử việc', aliases: ['TV'] },
  {
    code: 'OFFICIAL',
    label: 'Chính thức',
    aliases: ['Nhân viên chính thức', 'CT'],
  },
];

export const EMPLOYEE_DEPARTMENT_CODES = DEPARTMENTS.map((d) => d.code);
export const EMPLOYMENT_TYPE_CODES = EMPLOYMENT_TYPES.map((t) => t.code);

const toItem = ({ code, label }: CatalogEntry): EmployeeCatalogItem => ({
  code,
  label,
});

/** Danh mục trả cho web (`GET /api/v2/employees/catalog`). */
export function getEmployeeCatalog(): {
  departments: EmployeeCatalogItem[];
  employmentTypes: EmployeeCatalogItem[];
} {
  return {
    departments: DEPARTMENTS.map(toItem),
    employmentTypes: EMPLOYMENT_TYPES.map(toItem),
  };
}

/** Bỏ dấu, chữ thường, mọi ký tự không phải chữ/số thành 1 khoảng trắng. */
export function normalizeCatalogText(text: string): string {
  return stripVietnamese(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const buildIndex = (entries: readonly CatalogEntry[]) => {
  const index = new Map<string, string>();
  for (const e of entries) {
    for (const key of [e.code, e.label, ...e.aliases]) {
      index.set(normalizeCatalogText(key), e.code);
    }
  }
  return index;
};

const DEPARTMENT_INDEX = buildIndex(DEPARTMENTS);
const EMPLOYMENT_TYPE_INDEX = buildIndex(EMPLOYMENT_TYPES);
const DEPARTMENT_PREFIX = /^(phong|bo phan|to)\s+/;

/** Khớp phòng ban theo mã, nhãn hoặc tên khác (bỏ tiền tố "Phòng", "Bộ phận", "Tổ"). Không khớp → null. */
export function resolveDepartment(
  text: string | null | undefined,
): string | null {
  if (!text) return null;
  const key = normalizeCatalogText(text);
  return (
    DEPARTMENT_INDEX.get(key) ??
    DEPARTMENT_INDEX.get(key.replace(DEPARTMENT_PREFIX, '')) ??
    null
  );
}

/** Khớp hình thức làm việc theo mã, nhãn hoặc tên khác. Không khớp → null. */
export function resolveEmploymentType(
  text: string | null | undefined,
): string | null {
  if (!text) return null;
  return EMPLOYMENT_TYPE_INDEX.get(normalizeCatalogText(text)) ?? null;
}

/** Đoán hình thức từ chức danh ghi kiểu "HỌC VIỆC CVDV", "KTV (thử việc)". Không có → null. */
export function detectEmploymentTypeFromTitle(
  jobTitle: string | null | undefined,
): string | null {
  if (!jobTitle) return null;
  const key = ` ${normalizeCatalogText(jobTitle)} `;
  if (key.includes(' hoc viec ')) return 'APPRENTICE';
  if (key.includes(' thu viec ')) return 'PROBATION';
  return null;
}

const labelOf = (entries: readonly CatalogEntry[], code?: string | null) =>
  code ? (entries.find((e) => e.code === code)?.label ?? code) : undefined;

/** Nhãn phòng ban; mã không có trong danh mục (dữ liệu cũ) trả lại nguyên giá trị. */
export const departmentLabel = (code?: string | null) =>
  labelOf(DEPARTMENTS, code);

export const employmentTypeLabel = (code?: string | null) =>
  labelOf(EMPLOYMENT_TYPES, code);
