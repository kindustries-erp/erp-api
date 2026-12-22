import {
  ImportColumnDef,
  ImportSchema,
  XLSX_IMPORT_MAX_ROWS,
} from '@/v2/core/engines/xlsx';

import { NATIONAL_ID_PATTERN } from '../dto/create-employee-management.dto';
import {
  BANK_ACCOUNT_NUMBER_PATTERN,
  normalizeBankAccountName,
  normalizeBankAccountNumber,
} from '../helpers/employee-bank.rules';

/** Một dòng nhân viên đọc từ file import (sau khi lõi xlsx-core ép kiểu). */
export interface EmployeeImportRow {
  employeeCode: string | null;
  fullName: string;
  nationalId: string | null;
  birthDate: Date | null;
  gender: string | null;
  socialInsuranceNo: string | null;
  branchCode: string | null;
  jobTitle: string | null;
  department: string | null;
  employmentType: string | null;
  phone: string | null;
  email: string | null;
  startDate: Date | null;
  leaveDate: Date | null;
  statusText: string | null;
  contractApprenticeship: string | null;
  contractProbation: string | null;
  contractLabor: string | null;
  documentFiles: string | null;
  missingDocuments: string | null;
  notes: string | null;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankAccountName: string | null;
  bankBranch: string | null;
}

export const EMPLOYEE_IMPORT_GENDERS = ['Nam', 'Nữ', 'Khác'] as const;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Mã số BHXH: 10 số (mã cũ) hoặc 12 số (mã mới theo luật mới, trùng số định danh). */
const SOCIAL_INSURANCE_PATTERN = /^(\d{10}|\d{12})$/;

/** Bỏ khoảng trắng và dấu chấm trong CCCD (người nhập hay viết `083 093 007 232`). */
const compactDigits = (value: unknown): string =>
  String(value).replace(/[\s.]/g, '');

/** Cột text tùy chọn: sai thì cảnh báo, để trống, không chặn import. */
const text = (
  key: keyof EmployeeImportRow,
  header: string,
  aliases: string[] = [],
  maxLength = 255,
): ImportColumnDef<EmployeeImportRow> => ({
  key,
  header,
  aliases,
  type: 'string',
  maxLength,
  onInvalid: 'warn',
});

const date = (
  key: keyof EmployeeImportRow,
  header: string,
  aliases: string[] = [],
  example?: string,
): ImportColumnDef<EmployeeImportRow> => ({
  key,
  header,
  aliases,
  type: 'date',
  onInvalid: 'warn',
  example,
  note: 'dd/MM/yyyy',
});

/**
 * Schema file import nhân viên. Tên cột khớp danh sách nhân sự BHXH của Greenway
 * (header có thể nằm ở dòng bất kỳ trong 20 dòng đầu, phần trong ngoặc được bỏ khi so khớp).
 * Chỉ "Họ và tên" bắt buộc; ô khác sai thì cảnh báo và để trống.
 */
export const EMPLOYEE_IMPORT_SCHEMA: ImportSchema<EmployeeImportRow> = {
  // Không đặt sheetName: đọc sheet đầu tiên (file BHXH có thêm sheet ẩn phía sau)
  maxRows: XLSX_IMPORT_MAX_ROWS,
  uniqueBy: ['nationalId'],
  columns: [
    {
      ...text('employeeCode', 'Mã nhân viên', ['Mã NV'], 50),
      transform: (v) => String(v).trim().toUpperCase(),
    },
    {
      key: 'fullName',
      header: 'Họ và tên',
      aliases: ['Họ tên', 'Tên nhân viên'],
      type: 'string',
      required: true,
      maxLength: 255,
      example: 'Nguyễn Văn A',
      width: 28,
    },
    {
      key: 'nationalId',
      header: 'Số CCCD',
      aliases: ['CCCD', 'CMND', 'CCCD/CMND', 'Số CCCD/CMND'],
      type: 'string',
      onInvalid: 'warn',
      transform: compactDigits,
      validate: (v) =>
        NATIONAL_ID_PATTERN.test(String(v))
          ? null
          : 'CCCD phải gồm 9 hoặc 12 chữ số, đã để trống',
      example: '001090000000',
      note: 'CCCD 12 số hoặc CMND 9 số; nhập dạng text để giữ số 0 đầu',
      width: 18,
    },
    date('birthDate', 'Ngày sinh', [], '01/01/1990'),
    {
      key: 'gender',
      header: 'Giới tính',
      type: 'enum',
      enumValues: EMPLOYEE_IMPORT_GENDERS,
      onInvalid: 'warn',
      example: 'Nam',
    },
    {
      ...text('socialInsuranceNo', 'Mã số BHXH', ['Số BHXH', 'Mã BHXH'], 20),
      transform: compactDigits,
      validate: (v) =>
        SOCIAL_INSURANCE_PATTERN.test(String(v))
          ? null
          : 'mã số BHXH phải gồm 10 số (mã cũ) hoặc 12 số (mã mới), đã để trống',
    },
    {
      ...text(
        'branchCode',
        'Nơi làm việc',
        ['Chi nhánh', 'Nơi làm', 'Mã chi nhánh'],
        50,
      ),
      transform: (v) => String(v).trim().toUpperCase(),
      note: 'Mã chi nhánh (xem sheet "Chi nhánh"); làm nhiều nơi thì ngăn bằng /, ví dụ LVL/ĐT',
    },
    text('jobTitle', 'Chức vụ', ['Chức danh']),
    {
      ...text('department', 'Phòng ban', ['Bộ phận']),
      note: 'Tên phòng ban trong danh mục (xem sheet "Phòng ban")',
      example: 'Dịch vụ',
    },
    {
      ...text('employmentType', 'Hình thức làm việc', ['Hình thức', 'Loại HĐ']),
      note: 'Học việc / Thử việc / Chính thức; trống thì đoán từ chức vụ (học việc / thử việc), còn lại là Chính thức',
      example: 'Chính thức',
    },
    text('phone', 'Số điện thoại', ['SĐT', 'Điện thoại']),
    {
      ...text('email', 'Email'),
      transform: (v) => String(v).trim().toLowerCase(),
      validate: (v) =>
        EMAIL_PATTERN.test(String(v)) ? null : 'email không hợp lệ',
    },
    date('startDate', 'Ngày vào làm', ['Ngày bắt đầu'], '01/09/2025'),
    date('leaveDate', 'Ngày nghỉ việc', ['Ngày nghỉ']),
    {
      ...text('statusText', 'Tình trạng', ['Trạng thái']),
      example: 'Đang làm',
      note: '"Đang làm" hoặc "Đã nghỉ (dd/MM/yyyy)"',
    },
    text('contractApprenticeship', 'HĐ học việc', ['Hợp đồng học việc'], 500),
    text('contractProbation', 'HĐ thử việc', ['Hợp đồng thử việc'], 500),
    text('contractLabor', 'HĐLĐ', ['Hợp đồng lao động'], 500),
    text(
      'documentFiles',
      'File HĐ/CCCD',
      ['File HĐ/CCCD trong thư mục 3.2', 'File hồ sơ'],
      1000,
    ),
    text('missingDocuments', 'Hồ sơ cần bổ sung', [], 1000),
    text('notes', 'Ghi chú', [], 2000),
    {
      ...text('bankName', 'Ngân hàng', ['Tên ngân hàng', 'Mã ngân hàng', 'NH']),
      note: 'Mã hoặc tên viết tắt (VCB, Vietcombank...), xem sheet "Ngân hàng"',
      example: 'VCB',
    },
    {
      ...text(
        'bankAccountNumber',
        'Số tài khoản',
        ['STK', 'Số TK', 'Tài khoản ngân hàng'],
        50,
      ),
      transform: (v) => normalizeBankAccountNumber(String(v)),
      validate: (v) =>
        BANK_ACCOUNT_NUMBER_PATTERN.test(String(v))
          ? null
          : 'số tài khoản gồm 4–30 chữ hoặc số, đã để trống',
      note: 'Nhập dạng text để giữ số 0 đầu',
    },
    {
      ...text('bankAccountName', 'Chủ tài khoản', [
        'Tên chủ tài khoản',
        'Tên tài khoản',
      ]),
      transform: (v) => normalizeBankAccountName(String(v)),
    },
    text('bankBranch', 'Chi nhánh ngân hàng', ['Chi nhánh NH']),
  ],
};
