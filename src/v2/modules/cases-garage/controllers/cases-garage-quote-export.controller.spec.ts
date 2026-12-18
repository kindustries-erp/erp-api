import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Readable } from 'node:stream';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CaseRepairQuoteExportService } from '../services/case-repair-quote-export.service';
import { CasesGarageQuoteExportController } from './cases-garage-quote-export.controller';

const handler = CasesGarageQuoteExportController.prototype.repairQuote;

describe('CasesGarageQuoteExportController', () => {
  it('GET api/v2/cases-garage/:id/export/repair-quote, quyền GARAGE READ', () => {
    expect(
      Reflect.getMetadata(PATH_METADATA, CasesGarageQuoteExportController),
    ).toBe('api/v2/cases-garage');
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(
      ':id/export/repair-quote',
    );
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.GET,
    );
    expect(Reflect.getMetadata(RBAC_PERMISSIONS_KEY, handler)).toEqual([
      { resource: ErpResource.GARAGE, action: ErpAction.READ },
    ]);
  });

  it('trả file xlsx kèm tên file đính kèm', async () => {
    const quotes = {
      export: jest.fn().mockResolvedValue({
        buffer: Buffer.from('xlsx'),
        fileName: 'BaoGiaSuaChua_A.xlsx',
      }),
    };
    const res = { setHeader: jest.fn(), end: jest.fn() };
    await new CasesGarageQuoteExportController(quotes as never).repairQuote(
      'id-1',
      'branch-1',
      res as never,
    );
    expect(quotes.export).toHaveBeenCalledWith('branch-1', 'id-1');
    expect(res.setHeader).toHaveBeenCalledWith(
      'Content-Disposition',
      'attachment; filename="BaoGiaSuaChua_A.xlsx"',
    );
    expect(res.end).toHaveBeenCalledWith(Buffer.from('xlsx'));
  });
});

describe('CaseRepairQuoteExportService', () => {
  const record = {
    caseCode: 'VV-1',
    services: [],
    quoteDetail: null,
  };

  function setup(logo: string | null, stream?: Readable) {
    const detail = { findById: jest.fn().mockResolvedValue(record) };
    const profile = {
      getProfile: jest.fn().mockResolvedValue({
        companyName: 'Garage',
        address: 'HCM',
        mobiPhone: '0909',
        logo,
      }),
    };
    const files = {
      getFileStream: jest.fn().mockResolvedValue({ stream }),
    };
    const service = new CaseRepairQuoteExportService(
      detail as never,
      profile as never,
      files as never,
    );
    return { service, detail, files };
  }

  it('đọc logo upload theo mã file; logo lỗi định dạng thì dùng logo dự phòng', async () => {
    const { service, detail, files } = setup(
      '/api/v1/files/f1',
      Readable.from([Buffer.from('not-an-image')]),
    );
    const result = await service.export('b1', 'c1');
    expect(detail.findById).toHaveBeenCalledWith('b1', 'c1');
    expect(files.getFileStream).toHaveBeenCalledWith('f1');
    expect(result.fileName).toBe('BaoGiaSuaChua_VV-1.xlsx');
    expect(result.buffer.length).toBeGreaterThan(0);
  });

  it('không có logo thì không đọc file', async () => {
    const { service, files } = setup(null);
    await service.export(undefined, 'c1');
    expect(files.getFileStream).not.toHaveBeenCalled();
  });
});
