import * as ExcelJS from 'exceljs';
import type { CaseDetail } from '../../services/case-detail-query.service';
import { buildInsuranceSettlementWorkbook } from './repair-quote-workbook.builder';
import { buildRepairQuoteInsurance } from './repair-quote-insurance.model';
import { buildRepairQuoteModel } from './repair-quote.model';
import { percentFormat } from './repair-quote-sheet.helper';

const job = (lineNumber: number, productName: string, price: number) => ({
  id: String(lineNumber),
  lineNumber,
  productName,
  productTypeCode: 'DV',
  unitName: 'Công',
  quantity: 1,
  unitPrice: price,
  amountBeforeTax: price,
  taxRate: 8,
  lineDiscountRate: 0,
  lineDiscountAmount: 0,
  externalDeletedAt: null,
});

/** Tờ Quyết toán lệnh mẫu: 2.000.000, giảm 10%, miễn thường 500.000, thuế 8%. */
const settlementCase = () =>
  ({
    caseCode: 'GR-PDV2612-0031',
    voucherCustomerName: 'Khách A',
    customerPhone: '84377331598',
    advisorName: 'Cố vấn A',
    totalAmountWithTax: 1_944_000,
    vatAmount: 144_000,
    insurerReceivableAmount: 1_404_000,
    services: [
      job(1, 'Sơn cửa trước trái', 800_000),
      job(2, 'Công tháo lắp', 0),
      job(3, 'Sơn cửa sau trái', 800_000),
      job(4, 'Sơn cản sau trái', 400_000),
    ],
    quoteDetail: {
      isInsuranceVehicle: true,
      insurerName: 'Bảo hiểm DBV',
      preTaxAmount: 2_000_000,
      discountRate: 10,
      discountAmount: 200_000,
      deductibleAmount: 500_000,
      penaltyAmount: null,
    },
  }) as unknown as CaseDetail;

async function readSheet() {
  const model = buildRepairQuoteModel(settlementCase());
  if (!model.insurance) throw new Error('thiếu phần bảo hiểm');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(
    (await buildInsuranceSettlementWorkbook(
      model.party,
      model.insurance,
    )) as never,
  );
  const sheet = workbook.worksheets[0];
  const rows = new Map<unknown, unknown[]>();
  sheet.eachRow((row) => {
    const values: unknown[] = [];
    row.eachCell((cell) => {
      if ((!cell.isMerged || cell.master === cell) && cell.value !== null)
        values.push(cell.value);
    });
    // "Thành tiền", "Tổng cộng" có ở cả bảng hạng mục và bảng chia: giữ dòng đầu, dòng sau thêm hậu tố.
    if (values.length)
      rows.set(
        rows.has(values[0]) ? `${String(values[0])} 2` : values[0],
        values,
      );
  });
  return { sheet, rows };
}

describe('Excel Quyết toán lệnh', () => {
  it('có tiêu đề, đầu công ty hai chi nhánh, thông tin khách và bảo hiểm', async () => {
    const { sheet, rows } = await readSheet();
    expect(rows.has('QUYẾT TOÁN LỆNH')).toBe(true);
    expect(sheet.getCell('A1').font.name).toBe('Times New Roman');
    expect(sheet.getCell('A3').text).toContain('CN2: 554');
    expect(rows.has('Điện thoại: 0377 331 598')).toBe(true);
    expect(rows.has('Bảo hiểm: Bảo hiểm DBV')).toBe(true);
  });

  it('dòng hạng mục, tổng và bảng chia cùng số với bản in', async () => {
    const { rows } = await readSheet();
    expect(rows.get('STT')).toEqual([
      'STT',
      'Tên công việc',
      'ĐVT',
      'SL',
      '% VAT',
      'Đơn giá',
      'Thành tiền',
      'Giảm',
      'Tổng thành',
      'Đơn giá XHĐ',
    ]);
    expect(rows.get(1)).toEqual([
      1,
      'Sơn cửa trước trái',
      'Công',
      1,
      8,
      800_000,
      800_000,
      0,
      800_000,
      720_000,
    ]);
    // Dòng 0đ để trống Đơn giá XHĐ như bản in.
    expect(rows.get(2)).toHaveLength(9);
    expect(rows.get('Tổng cộng')).toEqual(['Tổng cộng', 2_144_000, 1_800_000]);
    expect(rows.get('Giảm giá')).toEqual(['Giảm giá', 10]);
    expect(rows.get('Thành tiền 2')).toEqual([
      'Thành tiền',
      0,
      500_000,
      1_300_000,
      1_800_000,
    ]);
    expect(rows.get('Tổng cộng 2')).toEqual([
      'Tổng cộng',
      0,
      540_000,
      1_404_000,
      1_944_000,
    ]);
  });

  it('phần trăm nguyên không để lại dấu chấm thừa trong Excel', () => {
    expect(percentFormat(8)).toBe('0"%"');
    expect(percentFormat(7.5)).toBe('0.0#"%"');
  });

  it('xe thường: khách trả toàn bộ, bảo hiểm bằng 0, không lấy tên người trả làm bảo hiểm', () => {
    const record = {
      ...settlementCase(),
      payerName: 'Khách A',
      quoteDetail: {
        isInsuranceVehicle: false,
        preTaxAmount: 2_000_000,
        discountRate: 10,
      },
    } as unknown as CaseDetail;
    const result = buildRepairQuoteInsurance(
      record,
      buildRepairQuoteModel(record),
    );
    expect(result.insurerName).toBe('');
    expect(result.split.customer).toEqual({
      preTax: 1_800_000,
      tax: 144_000,
      afterTax: 1_944_000,
    });
    expect(result.split.insurer).toEqual({ preTax: 0, tax: 0, afterTax: 0 });
  });

  it('giảm giá bằng số tiền, tỷ lệ lưu là 0: hiện tỷ lệ suy ra từ số tiền', () => {
    const record = {
      ...settlementCase(),
      quoteDetail: {
        isInsuranceVehicle: false,
        preTaxAmount: 2_000_000,
        discountRate: 0,
        discountAmount: 100_000,
      },
    } as unknown as CaseDetail;
    const { adjustments } = buildRepairQuoteInsurance(
      record,
      buildRepairQuoteModel(record),
    );
    expect(adjustments.discountRate).toBe(5);
  });
});
