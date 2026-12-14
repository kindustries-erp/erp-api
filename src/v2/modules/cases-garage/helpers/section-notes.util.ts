import { BadRequestException } from '@nestjs/common';

const MAX_KEYS = 30;
const MAX_LENGTH = 1000;
const KEY_PATTERN = /^[A-Z0-9_]{1,50}$/;

/**
 * Gộp ô "Khác…" theo mã khối: chuỗi rỗng xóa key, chuỗi khác ghi đè. Key phải là mã khối,
 * giá trị là chuỗi ≤1000 ký tự, tối đa 30 khối.
 */
export function mergeSectionNotes(
  current: Record<string, string> | null | undefined,
  patch: Record<string, unknown> | undefined,
): Record<string, string> {
  const next: Record<string, string> = { ...(current ?? {}) };
  if (!patch) return next;
  for (const [key, value] of Object.entries(patch)) {
    if (!KEY_PATTERN.test(key)) {
      throw new BadRequestException(`Mã khối ${key} không hợp lệ`);
    }
    if (value === null || value === '') {
      delete next[key];
      continue;
    }
    if (typeof value !== 'string' || value.length > MAX_LENGTH) {
      throw new BadRequestException(
        `Ghi chú khối ${key} phải là chuỗi tối đa ${MAX_LENGTH} ký tự`,
      );
    }
    next[key] = value.trim();
  }
  if (Object.keys(next).length > MAX_KEYS) {
    throw new BadRequestException('Quá nhiều ghi chú khối');
  }
  return next;
}
