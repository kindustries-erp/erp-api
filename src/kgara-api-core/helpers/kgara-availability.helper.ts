import { GoneException } from '@nestjs/common';
import { KgaraAccountKey } from '../enums/kgara-account.enum';

/** KGara đã ngừng hoạt động: mặc định ERP không gọi và không đồng bộ (2026-12-20, KINDU-5634). */
export const KGARA_DISABLED_MESSAGE = 'KGara đã ngừng, không còn đồng bộ.';

const ACCOUNT_KEYS = Object.values(KgaraAccountKey) as string[];

/**
 * Tài khoản KGara được phép đồng bộ:
 * - `KGARA_API_ENABLED=true`: mọi tài khoản (cứu dữ liệu).
 * - `KGARA_SYNC_ACCOUNTS=OJ`: chỉ các tài khoản liệt kê, cách nhau bằng dấu phẩy (KINDU-5733: TK2 greenwaycn2).
 */
export function enabledKgaraAccounts(): KgaraAccountKey[] {
  if (process.env.KGARA_API_ENABLED === 'true') {
    return Object.values(KgaraAccountKey);
  }
  const listed = (process.env.KGARA_SYNC_ACCOUNTS ?? '')
    .split(',')
    .map((v) => v.trim().toUpperCase())
    .filter((v) => ACCOUNT_KEYS.includes(v));
  return [...new Set(listed)] as KgaraAccountKey[];
}

/**
 * Có `accountKey`: tài khoản đó được bật. Không có: chỉ khi bật toàn bộ (`KGARA_API_ENABLED=true`).
 * Chỉ bật lại toàn bộ khi cần cứu dữ liệu từ KGara.
 */
export function isKgaraApiEnabled(accountKey?: string | null): boolean {
  if (process.env.KGARA_API_ENABLED === 'true') return true;
  if (!accountKey) return false;
  return enabledKgaraAccounts().includes(
    String(accountKey).toUpperCase() as KgaraAccountKey,
  );
}

export function assertKgaraApiEnabled(accountKey?: string | null): void {
  if (!isKgaraApiEnabled(accountKey)) {
    throw new GoneException(KGARA_DISABLED_MESSAGE);
  }
}
