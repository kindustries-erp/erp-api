import { ForbiddenException } from '@nestjs/common';
import { LoanEntity } from '../entities';

/**
 * Bắt buộc xác định danh tính người dùng sở hữu dữ liệu cá nhân.
 * Không cho phép bỏ trống userId để tránh truy vấn/thao tác vượt phạm vi.
 */
export function requireAuthenticatedUserId(userId?: string): string {
  const normalized = userId?.trim();
  if (!normalized) {
    throw new ForbiddenException('Không xác định được danh tính người dùng');
  }
  return normalized;
}

/**
 * Kiểm tra quyền sở hữu tuyệt đối đối với khoản vay cá nhân (Row-level ownership).
 * Kể cả Admin cũng không được xem/thao tác khoản vay của người khác hoặc bản ghi không có chủ sở hữu.
 */
export function assertLoanOwnership(loan: LoanEntity, userId?: string): void {
  const ownerId = requireAuthenticatedUserId(userId);
  if (!loan.createdBy || loan.createdBy !== ownerId) {
    throw new ForbiddenException(
      'Bạn không có quyền thao tác trên khoản vay của người khác',
    );
  }
}

export function generateLoanCode(): string {
  const timestamp = Date.now().toString().slice(-6);
  return `LOAN-${timestamp}`;
}

export function resolveFirstPaymentDate(
  startDate: string,
  firstPaymentDate?: string | null,
): string {
  if (firstPaymentDate && firstPaymentDate >= startDate) {
    return firstPaymentDate;
  }
  return startDate;
}
