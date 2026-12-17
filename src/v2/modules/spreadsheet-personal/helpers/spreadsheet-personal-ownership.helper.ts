import { ForbiddenException } from '@nestjs/common';
import type { SpreadsheetPersonalEntity } from '../entities';

export function requirePersonalUserId(userId?: string): string {
  const normalized = userId?.trim();
  if (!normalized) {
    throw new ForbiddenException('Không xác định được danh tính người dùng');
  }
  return normalized;
}

export function assertSpreadsheetOwnership(
  entity: SpreadsheetPersonalEntity,
  userId?: string,
): void {
  const ownerId = requirePersonalUserId(userId);
  if (!entity.createdBy || entity.createdBy !== ownerId) {
    throw new ForbiddenException(
      'Bạn không có quyền truy cập bảng tính của người khác',
    );
  }
}
