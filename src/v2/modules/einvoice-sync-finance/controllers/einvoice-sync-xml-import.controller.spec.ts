import { BadRequestException } from '@nestjs/common';

import { RBAC_ANY_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction } from '@/v2/core/platform/rbac';

import {
  EinvoiceSyncXmlImportController,
  xmlImportFileFilter,
} from './einvoice-sync-xml-import.controller';

describe('EinvoiceSyncXmlImportController', () => {
  const xmlImport = {
    importFiles: jest.fn().mockResolvedValue({ runId: 'r1' }),
  };
  const ctrl = new EinvoiceSyncXmlImportController(xmlImport as never);

  it('cần quyền tạo hoặc sửa hóa đơn', () => {
    const perms = Reflect.getMetadata(
      RBAC_ANY_PERMISSIONS_KEY,
      ctrl.importFiles,
    );
    expect(perms.map((p: { action: string }) => p.action)).toEqual([
      ErpAction.UPDATE,
      ErpAction.CREATE,
    ]);
  });

  it('chuyển tệp sang service V2 theo chiều, kèm runId và người nhập', async () => {
    const file = {
      originalname: 'a.xml',
      buffer: Buffer.from('<x/>'),
      mimetype: 'text/xml',
    };
    await ctrl.importFiles(
      'OUT',
      [file] as never,
      { user: { sub: 'u1' } },
      'r1',
    );
    expect(xmlImport.importFiles).toHaveBeenCalledWith(
      [{ filename: 'a.xml', buffer: file.buffer, mimetype: 'text/xml' }],
      'OUT',
      { runId: 'r1', userId: 'u1' },
    );
  });

  it('không có tệp thì 400', () => {
    expect(() => ctrl.importFiles('IN', [], {})).toThrow(BadRequestException);
  });

  it('bộ lọc chỉ nhận xml/pdf/zip', () => {
    const cb = jest.fn();
    xmlImportFileFilter(null, { originalname: 'A.ZIP', mimetype: 'x' }, cb);
    xmlImportFileFilter(
      null,
      { originalname: 'a.exe', mimetype: 'application/octet-stream' },
      cb,
    );
    expect(cb.mock.calls[0]).toEqual([null, true]);
    expect(cb.mock.calls[1][0]).toBeInstanceOf(BadRequestException);
    expect(cb.mock.calls[1][1]).toBe(false);
  });
});
