import { createHash } from 'crypto';

/** Sắp khóa của object để cùng nội dung luôn cho cùng chuỗi; thứ tự mảng giữ nguyên. */
function sortKeys(_key: string, value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const source = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(source)
      .sort()
      .map((k) => [k, source[k]]),
  );
}

/** Dấu nội dung lệnh (sha256 hex), không phụ thuộc thứ tự trường. */
export function hashRequest(payload: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(payload ?? null, sortKeys))
    .digest('hex');
}
