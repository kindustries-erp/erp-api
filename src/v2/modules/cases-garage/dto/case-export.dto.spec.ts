import 'reflect-metadata';
import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';
import { ExportCasesDto } from './case-export.dto';

/** Cùng cấu hình với ValidationPipe toàn cục. */
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});
const meta: ArgumentMetadata = { type: 'body', metatype: ExportCasesDto };
const check = (body: unknown) => pipe.transform(body, meta);

describe('ExportCasesDto', () => {
  it('nhận cả hai chế độ', async () => {
    await expect(
      check({
        mode: 'by-period',
        date_from: '2026-10-01',
        date_to: '2026-10-31',
        date_type: 'case_date',
        status: 'all',
        selectedColumns: ['caseCode', 'accountKey', 'dataAsOf'],
      }),
    ).resolves.toBeDefined();
    await expect(
      check({
        mode: 'by-current-filter',
        search: '51A',
        column_filters: '{}',
        origin: 'NATIVE',
      }),
    ).resolves.toBeDefined();
    await expect(
      check({ mode: 'by-period', template: 'profit' }),
    ).resolves.toBeDefined();
  });

  it.each([
    [{}],
    [{ mode: 'x' }],
    [{ mode: 'by-period', date_from: '01/10/2026' }],
    [{ mode: 'by-period', status: 'paid' }],
    [{ mode: 'by-period', template: 'x' }],
    [{ mode: 'by-period', selectedColumns: ['soChungTu'] }],
    [{ mode: 'by-period', selectedColumns: ['caseCode', 'caseCode'] }],
    [{ mode: 'by-period', branchId: 'b1' }],
  ])('từ chối %p', async (body) => {
    await expect(check(body)).rejects.toThrow();
  });
});
