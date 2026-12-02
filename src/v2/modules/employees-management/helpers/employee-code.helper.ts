/** Mã nhân viên: tiền tố `NV-` và số thứ tự 3 chữ số. Hàm thuần, không gọi DB. */

export const EMPLOYEE_CODE_PREFIX = 'NV-';

/**
 * Khóa tư vấn tuần tự hóa việc cấp mã (tạo tay và import dùng chung), tránh hai lượt ghi cùng lấy một mã.
 * Giữ giá trị cũ của import để tương thích với các lượt import đang chạy khi deploy.
 */
export const EMPLOYEE_CODE_LOCK_KEY = 'employees_management_import';

/** Chuẩn hóa mã nhập vào: bỏ khoảng trắng đầu/cuối và viết hoa. */
export const normalizeEmployeeCode = (code: string): string =>
  code.trim().toUpperCase();

/**
 * Mã tự sinh hợp lệ: `NV-` + tối đa 6 chữ số. Mã khác dạng (nhập tay, mã test `E2E<timestamp>`,
 * hay `NV-<timestamp>` sinh lỗi trước đây) không được tính, để không đẩy số thứ tự lên bất thường.
 */
const SEQUENCE_CODE = /^NV-(\d{1,6})$/;

/** Mã kế tiếp: số lớn nhất trong các mã dạng `NV-<số>` đã có (kể cả đã xóa mềm), cộng 1, đệm 3 chữ số. */
export const nextEmployeeCode = (existingCodes: string[]): string => {
  let maxSeq = 0;
  for (const code of existingCodes) {
    const match = SEQUENCE_CODE.exec(normalizeEmployeeCode(String(code ?? '')));
    if (match) maxSeq = Math.max(maxSeq, parseInt(match[1], 10));
  }
  return `${EMPLOYEE_CODE_PREFIX}${String(maxSeq + 1).padStart(3, '0')}`;
};
