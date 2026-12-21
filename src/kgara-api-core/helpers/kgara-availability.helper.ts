import { GoneException } from '@nestjs/common';

/** KGara đã ngừng hoạt động: mặc định ERP không gọi và không đồng bộ (2026-12-20, KINDU-5634). */
export const KGARA_DISABLED_MESSAGE = 'KGara đã ngừng, không còn đồng bộ.';

/** Chỉ bật lại (`KGARA_API_ENABLED=true`) khi cần cứu dữ liệu từ KGara. */
export function isKgaraApiEnabled(): boolean {
  return process.env.KGARA_API_ENABLED === 'true';
}

export function assertKgaraApiEnabled(): void {
  if (!isKgaraApiEnabled()) {
    throw new GoneException(KGARA_DISABLED_MESSAGE);
  }
}
