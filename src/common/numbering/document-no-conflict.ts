import { ConflictException } from '@nestjs/common';

const PG_UNIQUE_VIOLATION = '23505';

/** Lỗi trùng của đúng cột số chứng từ, không tính ràng buộc duy nhất khác của bảng. */
export function isDocumentNoConflict(error: unknown, column: string): boolean {
  const driver = (
    error as { driverError?: { code?: string; constraint?: string } } | null
  )?.driverError;
  return (
    driver?.code === PG_UNIQUE_VIOLATION &&
    String(driver.constraint ?? '').includes(column)
  );
}

/** Lưu chứng từ có số do người dùng gõ: trùng số thì trả 409 dễ hiểu, lỗi khác giữ nguyên. */
export async function saveWithTypedNo<T>(
  column: string,
  documentNo: string,
  save: () => Promise<T>,
): Promise<T> {
  try {
    return await save();
  } catch (error) {
    if (!isDocumentNoConflict(error, column)) throw error;
    throw new ConflictException(
      `Số phiếu ${documentNo} đã tồn tại. Hãy nhập số khác hoặc để trống để hệ thống tự cấp.`,
    );
  }
}
