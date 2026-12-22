import * as ExcelJS from 'exceljs';
import type { CaseDetail } from '../../services/case-detail-query.service';
import {
  decodeDataUriLogo,
  fallbackQuoteLogo,
  logoFileId,
  placeQuoteLogo,
  readQuoteLogo,
} from './repair-quote-logo';
import {
  buildRepairQuoteWorkbook,
  repairQuoteFileName,
} from './repair-quote-workbook.builder';
import { buildRepairQuoteModel, formatQuotePhone } from './repair-quote.model';
import { viMoneyWords } from './vi-money-words';

const line = (over: Record<string, unknown>) => ({
  id: String(over.lineNumber),
  lineNumber: 1,
  productCode: null,
  productName: null,
  description: null,
  productTypeCode: null,
  unitName: 'cái',
  quantity: 1,
  unitPrice: 0,
  amountBeforeTax: 0,
  taxRate: 0,
  lineDiscountRate: 0,
  lineDiscountAmount: 0,
  externalDeletedAt: null,
  ...over,
});

function caseDetail(): CaseDetail {
  return {
    caseCode: 'VV-20261216-017',
    customerName: 'KH gốc',
    voucherCustomerName: 'Công ty ABC',
    customerPhone: '84912345678',
    licensePlate: '51H-123.45',
    vehicleBrandName: 'Toyota',
    vehicleModelName: 'Vios',
    chassisNumber: 'VIN001',
    issuedAt: '2026-11-01T01:00:00.000Z',
    receivedAt: null,
    expectedCompletionAt: null,
    vatAmount: 0,
    totalAmountWithTax: 5_882_000,
    paidAmount: 0,
    advisorName: 'Nguyễn Văn A',
    quoteDetail: {
      customerAddress: '12 Nguyễn Văn Linh',
      customerPhone: null,
      taxCode: null,
      driverName: null,
      engineNumber: null,
      odometerKm: 103942,
      preTaxAmount: null,
      discountAmount: null,
    },
    services: [
      line({
        lineNumber: 2,
        productCode: 'DV2',
        productName: 'Công kiểm tra gầm',
        productTypeCode: 'DV',
        unitPrice: 400_000,
        amountBeforeTax: 400_000,
      }),
      line({
        lineNumber: 1,
        productCode: 'DV1',
        productName: 'Công thay dầu',
        productTypeCode: 'DV',
        unitPrice: 300_000,
        amountBeforeTax: 300_000,
      }),
      line({
        lineNumber: 3,
        productCode: 'PT3',
        productName: 'Dầu nhớt',
        quantity: 6.6,
        unitPrice: 320_000,
        amountBeforeTax: 2_112_000,
        taxRate: 8,
      }),
      line({
        lineNumber: 4,
        productName: 'Dòng đã xóa',
        amountBeforeTax: 999,
        externalDeletedAt: '2026-11-02T00:00:00.000Z',
      }),
    ],
  } as unknown as CaseDetail;
}

const png = (width: number, height: number) => {
  const buffer = Buffer.alloc(33);
  buffer.writeUInt32BE(0x89504e47, 0);
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
};

describe('buildRepairQuoteModel', () => {
  it('tách nhóm theo loại DV, sắp theo số dòng, bỏ dòng đã xóa và lấy giờ VN', () => {
    const model = buildRepairQuoteModel(caseDetail());
    expect(model.services.rows.map((r) => r.code)).toEqual(['DV1', 'DV2']);
    expect(model.services.amount).toBe(700_000);
    expect(model.parts.rows).toHaveLength(1);
    expect(model.parts.rows[0]).toMatchObject({
      taxRate: 8,
      discountRate: null,
    });
    expect(model.party).toMatchObject({
      customerName: 'Công ty ABC',
      phone: '+84 912 345 678',
      receivedDate: '01/11/2026',
      receivedTime: '08:00',
      odometer: '103.942',
    });
    expect(model.totals).toMatchObject({
      total: 5_882_000,
      remaining: 5_882_000,
    });
  });

  it('số điện thoại không đủ 9 số giữ nguyên; số tiền bằng chữ', () => {
    expect(formatQuotePhone('1900')).toBe('1900');
    expect(viMoneyWords(5_882_000)).toBe(
      'Năm triệu tám trăm tám mươi hai nghìn đồng',
    );
    expect(viMoneyWords(1_005)).toBe('Một nghìn không trăm lẻ năm đồng');
    expect(viMoneyWords(0)).toBe('');
  });
});

describe('repair quote logo', () => {
  it('đọc PNG, nhận data URI và mã file /api/v1/files/<id>', () => {
    expect(readQuoteLogo(png(600, 300))).toMatchObject({
      extension: 'png',
      width: 600,
      height: 300,
    });
    expect(readQuoteLogo(Buffer.from('<svg/>'))).toBeNull();
    const encoded = png(1, 1).toString('base64');
    expect(decodeDataUriLogo(`data:image/png;base64,${encoded}`)).toEqual(
      png(1, 1),
    );
    expect(decodeDataUriLogo('/api/v1/files/abc')).toBeNull();
    expect(logoFileId('/api/v1/files/abc%2D1')).toBe('abc-1');
    expect(logoFileId('https://x.com/a.png')).toBeNull();
  });

  it('logo dự phòng đóng gói đọc được; vị trí canh phải vùng H–J', () => {
    expect(fallbackQuoteLogo()).toMatchObject({ extension: 'png', width: 300 });
    const place = placeQuoteLogo({ width: 600, height: 300 });
    expect(place.ext).toEqual({ width: 112, height: 56 });
    expect(place.tl.col).toBeGreaterThan(7);
    expect(place.tl.col).toBeLessThan(10);
  });
});

describe('buildRepairQuoteWorkbook', () => {
  it('ghi sheet cùng bố cục bản in, gộp ô, định dạng tiền và logo', async () => {
    const buffer = await buildRepairQuoteWorkbook(
      buildRepairQuoteModel(caseDetail()),
      { companyName: 'Garage Demo', address: '1 Lê Lợi', phone: '0909' },
      fallbackQuoteLogo(),
    );
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as never);
    const sheet = workbook.worksheets[0];
    expect(sheet.getCell('A1').value).toBe('Garage Demo');
    expect(sheet.getCell('A5').value).toBe('BÁO GIÁ SỬA CHỮA');
    expect(sheet.getCell('A5').isMerged).toBe(true);
    expect(sheet.getCell('D6').value).toBe('Số lệnh: VV-20261216-017');
    const texts: string[] = [];
    sheet.eachRow((row) =>
      row.eachCell((cell) => {
        // Ô phụ của vùng gộp trỏ về ô chính; chỉ đọc ô chính có giá trị.
        if (cell.isMerged && cell.master !== cell) return;
        if (typeof cell.value === 'string') texts.push(cell.value);
      }),
    );
    expect(texts).toContain('Tổng Cộng NHÂN CÔNG - DỊCH VỤ');
    expect(texts).toContain('Dầu nhớt');
    expect(texts.some((t) => t.includes('Năm triệu tám trăm'))).toBe(true);
    expect(texts).toContain('Nguyễn Văn A');
    const oilRow = sheet.getColumn(3).values.findIndex((v) => v === 'Dầu nhớt');
    expect(sheet.getCell(oilRow, 7).value).toBe(2_112_000);
    expect(sheet.getCell(oilRow, 7).numFmt).toBe('#,##0');
    // Chữ canh trái trong ô có viền chừa lề qua định dạng; đầu công ty không viền thì giữ nguyên.
    expect(sheet.getCell(oilRow, 3).numFmt).toBe('_.@');
    expect(sheet.getCell('A1').numFmt).not.toBe('_.@');
    expect(sheet.getImages()).toHaveLength(1);
  });

  it('có ghi chú sửa chữa thì in khung "Ghi chú" dưới ghi chú bảo hành; không có thì bỏ', async () => {
    const read = async (completionNote: string | null) => {
      const buffer = await buildRepairQuoteWorkbook(
        buildRepairQuoteModel({ ...caseDetail(), completionNote }),
        { companyName: 'Garage Demo', address: null, phone: null },
        fallbackQuoteLogo(),
      );
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer as never);
      const texts: string[] = [];
      workbook.worksheets[0].eachRow((row) =>
        row.eachCell((cell) => {
          if (cell.isMerged && cell.master !== cell) return;
          if (typeof cell.value === 'string') texts.push(cell.value);
        }),
      );
      return texts;
    };
    expect(await read('  Lần sau thay má phanh  ')).toContain(
      'Ghi chú: Lần sau thay má phanh',
    );
    expect((await read(null)).some((t) => t.startsWith('Ghi chú:'))).toBe(
      false,
    );
  });

  it('tên file chỉ giữ ký tự an toàn', () => {
    expect(repairQuoteFileName('VV-2026/01')).toBe(
      'BaoGiaSuaChua_VV-2026_01.xlsx',
    );
    expect(repairQuoteFileName(null)).toBe('BaoGiaSuaChua_phieu.xlsx');
  });
});
