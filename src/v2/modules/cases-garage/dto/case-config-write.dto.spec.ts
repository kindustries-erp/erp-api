import 'reflect-metadata';
import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';
import { UpdateCaseConfigDto } from './case-config-write.dto';

/** Cùng cấu hình với ValidationPipe toàn cục. */
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});
const meta: ArgumentMetadata = { type: 'body', metatype: UpdateCaseConfigDto };
const check = (body: unknown) => pipe.transform(body, meta);

describe('UpdateCaseConfigDto', () => {
  it('nhận body hợp lệ, cho null ở phân loại, danh mục và ghi chú', async () => {
    await expect(
      check({
        categoryId: null,
        classification: null,
        internalNotes: null,
        excludeFromDebt: true,
        excludeFromReports: false,
        customAttributes: { a: '1' },
      }),
    ).resolves.toMatchObject({ excludeFromDebt: true });
    await expect(check({})).resolves.toBeDefined();
  });

  it.each([
    ['excludeFromDebt', null],
    ['excludeFromReports', 'true'],
    ['customAttributes', null],
    ['categoryId', 'khong-phai-uuid'],
    ['licensePlate', '51A'],
    ['classificationManuallyCleared', true],
  ])('từ chối %s = %p', async (key, value) => {
    await expect(check({ [key]: value })).rejects.toThrow();
  });
});
