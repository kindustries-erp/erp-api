import { Readable } from 'node:stream';
import type { FilesService } from '@/files/files.service';
import type { CompanyProfileManagementService } from '@/v2/modules/company-profile-management';
import {
  fallbackQuoteLogo,
  type QuoteLogoImage,
} from '../export/repair-quote/repair-quote-logo';
import { buildRepairQuoteWorkbook } from '../export/repair-quote/repair-quote-workbook.builder';
import type { CaseDetailQueryService } from './case-detail-query.service';
import type { CaseInvoiceLineService } from './case-invoice-line.service';
import { CaseRepairQuoteExportService } from './case-repair-quote-export.service';

jest.mock('../export/repair-quote/repair-quote.model', () => ({
  buildRepairQuoteModel: () => ({}),
}));
jest.mock('../export/repair-quote/repair-quote-workbook.builder', () => ({
  buildRepairQuoteWorkbook: jest.fn(() => Promise.resolve(Buffer.from('x'))),
  repairQuoteFileName: () => 'bao-gia.xlsx',
}));

/** PNG tối thiểu để đọc kích thước; chiều rộng dùng để nhận ra ảnh nào được chọn. */
const png = (width: number) => {
  const buffer = Buffer.alloc(32);
  buffer.writeUInt32BE(0x89504e47, 0);
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(10, 20);
  return buffer;
};

const FILES: Record<string, Buffer> = {
  web: png(100),
  doc: png(200),
  svg: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
};

describe('CaseRepairQuoteExportService: chọn logo', () => {
  const usedLogo = async (profile: {
    logo: string | null;
    documentLogo: string | null;
  }) => {
    const service = new CaseRepairQuoteExportService(
      {
        findById: () =>
          Promise.resolve({
            caseCode: 'GR-PDV2612-0001',
            invoiceLinesSummary: { enabled: false },
          }),
      } as unknown as CaseDetailQueryService,
      {
        getProfile: () => Promise.resolve(profile),
      } as unknown as CompanyProfileManagementService,
      {
        getFileStream: (id: string) =>
          FILES[id]
            ? Promise.resolve({ stream: Readable.from([FILES[id]]) })
            : Promise.reject(new Error('không có file')),
      } as unknown as FilesService,
      {} as CaseInvoiceLineService,
    );
    await service.export('b1', 'c1');
    return (buildRepairQuoteWorkbook as jest.Mock).mock
      .lastCall?.[2] as QuoteLogoImage | null;
  };
  const url = (id: string) => `/api/v1/files/${id}`;

  it('có cả hai thì dùng logo chứng từ', async () => {
    const logo = await usedLogo({ logo: url('web'), documentLogo: url('doc') });
    expect(logo?.width).toBe(200);
  });

  it.each([
    ['chưa có', null],
    ['đã mất file', url('missing')],
    ['không phải PNG/JPG', url('svg')],
  ])('logo chứng từ %s thì dùng logo web', async (_name, documentLogo) => {
    const logo = await usedLogo({ logo: url('web'), documentLogo });
    expect(logo?.width).toBe(100);
  });

  it('cả hai không đọc được thì dùng logo dự phòng', async () => {
    const logo = await usedLogo({ logo: url('svg'), documentLogo: null });
    expect(logo).toBe(fallbackQuoteLogo());
    expect(logo).not.toBeNull();
  });
});
