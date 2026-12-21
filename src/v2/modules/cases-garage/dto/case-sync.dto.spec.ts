import 'reflect-metadata';
import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';
import { StartCaseSyncDto } from './case-sync.dto';

/** Cùng cấu hình với ValidationPipe toàn cục. */
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});
const meta: ArgumentMetadata = { type: 'body', metatype: StartCaseSyncDto };
const check = (body: unknown) => pipe.transform(body, meta);

describe('StartCaseSyncDto', () => {
  it('nhận body như drawer đồng bộ gửi', async () => {
    await expect(
      check({
        scope: 'all',
        from: '2026-06-01',
        to: '2026-11-29',
        includeDetails: true,
        forceDetails: false,
      }),
    ).resolves.toMatchObject({ scope: 'all' });
    await expect(check({ scope: 'gross-profit' })).resolves.toBeDefined();
    await expect(
      check({ scope: 'cases', accountKeys: ['OJ'] }),
    ).resolves.toMatchObject({ accountKeys: ['OJ'] });
  });

  it.each([
    [{}],
    [{ scope: 'payables' }],
    [{ scope: 'cases', from: '01/06/2026' }],
    [{ scope: 'cases', to: '2026-13-01' }],
    [{ scope: 'cases', includeDetails: 'true' }],
    [{ scope: 'cases', branchId: 'b1' }],
    [{ scope: 'cases', accountKeys: 'OJ' }],
    [{ scope: 'cases', accountKeys: ['XYZ'] }],
    [{ scope: 'cases', accountKeys: ['OJ', 'MAIN', 'OJ'] }],
  ])('từ chối %p', async (body) => {
    await expect(check(body)).rejects.toThrow();
  });
});
