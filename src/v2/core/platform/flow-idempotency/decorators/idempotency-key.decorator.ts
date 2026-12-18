import {
  BadRequestException,
  createParamDecorator,
  ExecutionContext,
} from '@nestjs/common';

/** Dùng cho `@ApiHeader(IDEMPOTENCY_KEY_HEADER)`. */
export const IDEMPOTENCY_KEY_HEADER = {
  name: 'Idempotency-Key',
  required: true,
};

/** Khớp cột `key` của bảng `idempotency_keys_flow`. */
export const MAX_IDEMPOTENCY_KEY_LENGTH = 100;

/** Kiểm header `Idempotency-Key`: thiếu hoặc quá dài thì ném 400. */
export function parseIdempotencyKey(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value || value.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    throw new BadRequestException(
      `Cần header Idempotency-Key, tối đa ${MAX_IDEMPOTENCY_KEY_LENGTH} ký tự`,
    );
  }
  return value;
}

/** Khóa chống ghi trùng của lệnh ghi, đọc từ header `Idempotency-Key` (bắt buộc). */
export const IdempotencyKey = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    const request = ctx.switchToHttp().getRequest<{
      headers: Record<string, unknown>;
    }>();
    return parseIdempotencyKey(request.headers['idempotency-key']);
  },
);
