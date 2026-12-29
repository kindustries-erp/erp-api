import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import { InvoiceFilesZipDto } from '../dto/invoice-files-zip.dto';
import { InvoiceFilesZipController } from './invoice-files-zip.controller';

const invalid = (body: object) =>
  validateSync(plainToInstance(InvoiceFilesZipDto, body)).map(
    (error) => error.property,
  );

describe('InvoiceFilesZipController', () => {
  const zip = {
    preview: jest.fn(),
    prepare: jest.fn(),
    write: jest.fn(),
    runExclusive: jest.fn((_user: string, work: () => Promise<void>) => work()),
  };
  const ctrl = new InvoiceFilesZipController(zip as any);
  const req = { user: { sub: 'u1' } };
  beforeEach(() => jest.clearAllMocks());

  it('cả hai route cần quyền đọc hóa đơn', () => {
    for (const handler of [ctrl.preview, ctrl.download])
      expect(Reflect.getMetadata(RBAC_PERMISSIONS_KEY, handler)).toEqual([
        { resource: ErpResource.INVOICES, action: ErpAction.READ },
      ]);
  });

  it('lỗi kiểm tra xảy ra trước khi gửi header', async () => {
    const res = { setHeader: jest.fn() };
    zip.prepare.mockRejectedValueOnce(new BadRequestException('quá 500'));
    await expect(
      ctrl.download({ types: ['pdf'] }, req, 'b-dt', res as any),
    ).rejects.toThrow('quá 500');
    expect(res.setHeader).not.toHaveBeenCalled();
    expect(zip.write).not.toHaveBeenCalled();
  });

  it('ghi ZIP ra response trong khóa của người dùng', async () => {
    const res = { setHeader: jest.fn() };
    zip.prepare.mockResolvedValueOnce('plan');
    await ctrl.download({ types: ['pdf'] }, req, 'b-dt', res as any);
    expect(zip.runExclusive).toHaveBeenCalledWith('u1', expect.any(Function));
    expect(zip.prepare).toHaveBeenCalledWith({ types: ['pdf'] }, 'b-dt');
    expect(res.setHeader).toHaveBeenCalledWith(
      'Content-Type',
      'application/zip',
    );
    expect(zip.write).toHaveBeenCalledWith('plan', res);
  });

  it('kiểm dữ liệu vào', () => {
    expect(invalid({ types: ['pdf', 'xml'] })).toEqual([]);
    expect(invalid({ types: [] })).toEqual(['types']);
    expect(invalid({ types: ['exe'] })).toEqual(['types']);
    expect(invalid({ types: ['pdf'], ids: ['x'] })).toEqual(['ids']);
    expect(invalid({ types: ['pdf'], ids: [] })).toEqual(['ids']);
    expect(invalid({ types: ['pdf'], date_from: '01/02/2026' })).toEqual([
      'date_from',
    ]);
  });
});
