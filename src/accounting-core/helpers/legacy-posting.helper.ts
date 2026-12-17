import { ConflictException } from '@nestjs/common';

export const LEGACY_POSTING_DISABLED_MESSAGE =
  'Đã chuyển sang Nhật ký chung (v2). Sổ cũ chỉ còn để tra cứu và gỡ bút toán.';

/** Sổ cũ `erp_journal_entries` không nhận thêm hay sửa bút toán. Mọi cửa ghi cũ trả 409 qua đây. */
export function rejectLegacyPosting(): never {
  throw new ConflictException(LEGACY_POSTING_DISABLED_MESSAGE);
}
