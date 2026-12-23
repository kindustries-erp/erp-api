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
      { lineSet: 'INVOICE' },
      'branch-1',
      res as never,
    );
    expect(quotes.export).toHaveBeenCalledWith('branch-1', 'id-1', 'INVOICE');
    expect(res.setHeader).toHaveBeenCalledWith(
      'Content-Disposition',
      'attachment; filename="BaoGiaSuaChua_A.xlsx"',
    );
    expect(res.end).toHaveBeenCalledWith(Buffer.from('xlsx'));
  });
});

describe('GET :id/export/insurance-settlement', () => {
  it('quyền GARAGE READ, chuyển lineSet và trả file đính kèm', async () => {
    const settlement =
      CasesGarageQuoteExportController.prototype.insuranceSettlement;
    expect(Reflect.getMetadata(PATH_METADATA, settlement)).toBe(
      ':id/export/insurance-settlement',
    );
    expect(Reflect.getMetadata(RBAC_PERMISSIONS_KEY, settlement)).toEqual([
      { resource: ErpResource.GARAGE, action: ErpAction.READ },
    ]);
    const exportSettlement = jest.fn().mockResolvedValue({
      buffer: Buffer.from('xlsx'),
      fileName: 'QuyetToanLenh_A.xlsx',
    });
    const res = { setHeader: jest.fn(), end: jest.fn() };
    await new CasesGarageQuoteExportController({
      exportSettlement,
    } as never).insuranceSettlement(
      'id-1',
      { lineSet: 'ACTUAL' },
      'branch-1',
      res as never,
    );
    expect(exportSettlement).toHaveBeenCalledWith('branch-1', 'id-1', 'ACTUAL');
    expect(res.setHeader).toHaveBeenCalledWith(
      'Content-Disposition',
      'attachment; filename="QuyetToanLenh_A.xlsx"',
    );
  });
});

describe('CaseRepairQuoteExportService', () => {
  const summary = (enabled: boolean, matched = true) => ({
    enabled,
    lineCount: enabled ? 1 : 0,
    total: matched ? 1080 : 1000,
    caseTotal: 1080,
    difference: matched ? 0 : -80,
    matched,
  });
  const record = {
    caseCode: 'VV-1',
    services: [],
    quoteDetail: null,
    totalAmountWithTax: 1080,
    invoiceLinesSummary: summary(false),
  };
  const invoiceItem = {
    id: 'il-1',
    lineNumber: 1,
    description: null,
    productCode: 'HD1',
    productName: 'Bảo dưỡng tổng quát',
    productTypeCode: 'DV',
    unitName: 'Lần',
    quantity: 1,
    unitPrice: 1000,
    lineDiscountAmount: null,
    taxRate: 8,
    amountBeforeTax: 1000,
    amountWithTax: 1080,
    sourceLineId: null,
  };

  function setup(
    logo: string | null,
    stream?: Readable,
    rec: Record<string, unknown> = record,
  ) {
    const detail = { findById: jest.fn().mockResolvedValue(rec) };
    const invoiceLines = {
      list: jest.fn().mockResolvedValue({ items: [invoiceItem] }),
    };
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
      invoiceLines as never,
    );
    return { service, detail, files, invoiceLines };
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

  it('phiếu chưa bật: xuất dòng thực làm, gửi INVOICE thì 400', async () => {
    const { service, invoiceLines } = setup(null);
    const result = await service.export(undefined, 'c1');
    expect(result.fileName).toBe('BaoGiaSuaChua_VV-1.xlsx');
    expect(invoiceLines.list).not.toHaveBeenCalled();
    await expect(service.export(undefined, 'c1', 'INVOICE')).rejects.toThrow(
      'chưa bật',
    );
  });

  it('phiếu bật: thiếu lineSet thì 400 bắt chọn loại', async () => {
    const { service } = setup(null, undefined, {
      ...record,
      invoiceLinesSummary: summary(true),
    });
    await expect(service.export(undefined, 'c1')).rejects.toThrow('cần chọn');
  });

  it('phiếu bật: chọn INVOICE xuất dòng hóa đơn, tên file _HoaDon', async () => {
    const { service, invoiceLines } = setup(null, undefined, {
      ...record,
      invoiceLinesSummary: summary(true),
    });
    const result = await service.export('b1', 'c1', 'INVOICE');
    expect(invoiceLines.list).toHaveBeenCalledWith('b1', 'c1');
    expect(result.fileName).toBe('BaoGiaSuaChua_VV-1_HoaDon.xlsx');
  });

  it('phiếu bật: chọn ACTUAL không đọc dòng hóa đơn', async () => {
    const { service, invoiceLines } = setup(null, undefined, {
      ...record,
      invoiceLinesSummary: summary(true, false),
    });
    const result = await service.export('b1', 'c1', 'ACTUAL');
    expect(invoiceLines.list).not.toHaveBeenCalled();
    expect(result.fileName).toBe('BaoGiaSuaChua_VV-1.xlsx');
  });

  it('phiếu bật: chọn INVOICE mà tổng lệch thì 400', async () => {
    const { service } = setup(null, undefined, {
      ...record,
      invoiceLinesSummary: summary(true, false),
    });
    await expect(service.export('b1', 'c1', 'INVOICE')).rejects.toThrow(
      'chênh',
    );
  });

  it('Quyết toán lệnh: xe bảo hiểm và xe thường đều xuất được', async () => {
    for (const isInsuranceVehicle of [true, false]) {
      const { service } = setup(null, undefined, {
        ...record,
        quoteDetail: { isInsuranceVehicle },
      });
      const result = await service.exportSettlement('b1', 'c1');
      expect(result.fileName).toBe('QuyetToanLenh_VV-1.xlsx');
      expect(result.buffer.length).toBeGreaterThan(0);
    }
  });
});
