import * as ExcelJS from 'exceljs';
import type { CaseDetail } from '../../services/case-detail-query.service';
import { buildRepairQuoteWorkbook } from './repair-quote-workbook.builder';
import { buildRepairQuoteModel } from './repair-quote.model';

const line = (
  lineNumber: number,
  productName: string,
  price: number,
  productTypeCode = 'DV',
) => ({
  id: String(lineNumber),
  lineNumber,
  productCode: null,
  productName,
  description: null,
  productTypeCode,
  unitName: productTypeCode === 'DV' ? 'Công' : 'Cái',
  quantity: 1,
  unitPrice: price,
  amountBeforeTax: price,
  taxRate: 8,
  lineDiscountRate: 0,
  lineDiscountAmount: 0,
  externalDeletedAt: null,
});

/** Tờ giấy mẫu GR-PDV2612-0024; phụ tùng cố ý nhập đầu tiên để kiểm thứ tự. */
const paperCase = (over: Record<string, unknown> = {}) =>
  ({
    caseCode: 'GR-PDV2612-0024',
    totalAmountWithTax: 8_451_000,
    vatAmount: 626_000,
    insurerReceivableAmount: 6_605_900,
    customerReceivableAmount: 1_845_100,
    paidAmount: 0,
    advisorName: 'Cố vấn A',
    quoteDetail: {
      isInsuranceVehicle: true,
      insurerName: 'Tổng Công ty Bảo Hiểm Bảo Việt',
      preTaxAmount: 7_825_000,
      discountRate: null,
      discountAmount: null,
      deductibleAmount: 925_926,
      penaltyAmount: 782_500,
    },
    services: [
      line(1, 'Đèn xi nhan trước trái', 600_000, 'PT'),
      line(2, 'Sơn nắp cabo', 1_000_000),
      line(3, 'Sơn cản trước trái', 375_000),
      line(4, 'Các việc còn lại', 5_850_000),
    ],
    ...over,
  }) as unknown as CaseDetail;

describe('báo giá xe bảo hiểm', () => {
  it('nội bộ thanh toán: có số ở cột Nội bộ, không thuế; khách trả giảm', () => {
    const model = buildRepairQuoteModel(
      paperCase({
        totalAmountWithTax: 2_079_000,
        vatAmount: 154_000,
        insurerReceivableAmount: 1_539_000,
        customerReceivableAmount: 540_000,
        services: [line(1, 'Sơn', 3_250_000)],
        quoteDetail: {
          isInsuranceVehicle: true,
          preTaxAmount: 3_250_000,
          discountAmount: 325_000,
          deductibleAmount: 1_500_000,
          generalCommissionAmount: 1_000_000,
          internalPaymentApplied: true,
        },
      }),
    );
    expect(model.insurance?.split).toEqual({
      internal: { preTax: 1_000_000, tax: 0, afterTax: 1_000_000 },
      customer: { preTax: 500_000, tax: 40_000, afterTax: 540_000 },
      insurer: { preTax: 1_425_000, tax: 114_000, afterTax: 1_539_000 },
      total: { preTax: 2_925_000, tax: 154_000, afterTax: 3_079_000 },
    });
    expect(model.totals.internalPaid).toBe(1_000_000);
  });

  it('dịch vụ trước, phụ tùng sau, chia KHTT/BHTT từng dòng như tờ mẫu', () => {
    const { insurance } = buildRepairQuoteModel(paperCase());
    const rows = insurance?.rows ?? [];
    expect(rows.map((r) => [r.stt, r.name])).toEqual([
      [1, 'Sơn nắp cabo'],
      [2, 'Sơn cản trước trái'],
      [3, 'Các việc còn lại'],
      [4, 'Đèn xi nhan trước trái'],
    ]);
    const round = (pick: 'customerAmount' | 'insurerAmount') =>
      [rows[0], rows[1], rows[3]].map((r) => Math.round(r[pick]));
    expect(round('customerAmount')).toEqual([218_329, 81_873, 130_998]);
    expect(round('insurerAmount')).toEqual([781_671, 293_127, 469_002]);
  });

  it('bảng chia theo bên trả khớp tờ mẫu sau khi làm tròn đồng', () => {
    const { insurance } = buildRepairQuoteModel(paperCase());
    const rounded = (v?: { preTax: number; tax: number; afterTax: number }) =>
      v && [v.preTax, v.tax, v.afterTax].map(Math.round);
    expect(insurance?.totals).toEqual({
      amount: 7_825_000,
      tax: 626_000,
      total: 8_451_000,
    });
    expect(rounded(insurance?.split.customer)).toEqual([
      1_708_426, 136_674, 1_845_100,
    ]);
    expect(rounded(insurance?.split.insurer)).toEqual([
      6_116_574, 489_326, 6_605_900,
    ]);
  });

  it('xe không bảo hiểm giữ mẫu cũ', () => {
    const record = paperCase({ quoteDetail: { isInsuranceVehicle: false } });
    expect(buildRepairQuoteModel(record).insurance).toBeNull();
  });

  it('dòng xuất hóa đơn đã trừ giảm giá: vẫn chia theo tổng phiếu, không trừ hai lần', () => {
    const { insurance } = buildRepairQuoteModel(
      paperCase({
        totalAmountWithTax: 1_944_000,
        vatAmount: 144_000,
        insurerReceivableAmount: 1_404_000,
        quoteDetail: {
          isInsuranceVehicle: true,
          preTaxAmount: 2_000_000,
          discountRate: 10,
          discountAmount: 200_000,
        },
      }),
      [{ ...line(1, 'Sơn', 1_800_000), amountWithTax: 1_944_000 }],
    );
    expect(insurance?.rows[0]).toMatchObject({
      customerAmount: 500_000,
      insurerAmount: 1_300_000,
    });
    expect(insurance?.split.total.preTax).toBe(1_800_000);
  });

  it('ghi sheet có dòng Bảo hiểm, cột KHTT/BHTT và bảng chia', async () => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(
      (await buildRepairQuoteWorkbook(
        buildRepairQuoteModel(paperCase()),
      )) as never,
    );
    const sheet = workbook.worksheets[0];
    const values: unknown[] = [];
    sheet.eachRow((row) =>
      row.eachCell((c) => {
        if (!c.isMerged || c.master === c) values.push(c.value);
      }),
    );
    expect(JSON.stringify(values)).toContain('Tổng Công ty Bảo Hiểm Bảo Việt');
    expect(values).toEqual(
      expect.arrayContaining(['KHTT', 'BHTT', 'BH thanh toán', 8_451_000]),
    );
    const row = sheet
      .getColumn(2)
      .values.findIndex((v) => v === 'Sơn nắp cabo');
    expect(Math.round(Number(sheet.getCell(row, 8).value))).toBe(218_329);
    expect(sheet.getCell(row, 8).numFmt).toBe('#,##0');
  });
});
