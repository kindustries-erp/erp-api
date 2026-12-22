import { BadRequestException } from '@nestjs/common';
import { parseIdempotencyKey } from './idempotency-key.decorator';

describe('parseIdempotencyKey', () => {
  it('cắt khoảng trắng và nhận tới 100 ký tự', () => {
    expect(parseIdempotencyKey('  k1 ')).toBe('k1');
    expect(parseIdempotencyKey('x'.repeat(100))).toHaveLength(100);
  });

  it.each([undefined, '', '   ', 'x'.repeat(101), ['a', 'b']])(
    'thiếu hoặc sai thì 400: %p',
    (raw) => {
      expect(() => parseIdempotencyKey(raw)).toThrow(BadRequestException);
    },
  );
});
