import { ConflictException } from '@nestjs/common';

export const LEGACY_NETOFF_DISABLED_MESSAGE =
  'Cấn trừ và nhập sao kê đã chuyển sang V2. Trang V1 chỉ còn để xem.';

/** V1 không còn ghi cấn trừ hay nhập sao kê. Mọi cửa ghi cũ trả 409 qua đây. */
export function rejectLegacyNetoff(): never {
  throw new ConflictException(LEGACY_NETOFF_DISABLED_MESSAGE);
}
