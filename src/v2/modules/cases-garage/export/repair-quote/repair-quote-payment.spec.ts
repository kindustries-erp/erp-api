import * as ExcelJS from 'exceljs';
import type { CaseDetail } from '../../services/case-detail-query.service';
import { buildRepairQuoteInsurance } from './repair-quote-insurance.model';
import {
  buildQuotePayments,
  wholePayment,
  type QuotePaymentInput,
} from './repair-quote-payment.model';
import { buildRepairQuoteModel } from './repair-quote.model';
import {
  buildInsuranceSettlementWorkbook,
  buildRepairQuoteWorkbook,
} from './repair-quote-workbook.builder';

const NONE = { paid: 0, remaining: 0, over: 0 };
/** Khách phải trả 2.000.000 đã trả 2.260.000; bảo hiểm 2.160.000 chưa trả. */
const payerCollection = {
  customer: {
    due: 2_000_000,
    paid: 2_260_000,
    outstanding: 0,
    overCollected: 260_000,
  },
  insurer: {
    due: 2_160_000,
    paid: 0,
    outstanding: 2_160_000,
    overCollected: 0,
  },
};
const insured: QuotePaymentInput = {
  insured: true,
  due: { customer: 2_000_000, insurer: 2_160_000, total: 4_160_000 },
  paid: 2_260_000,
  payerCollection,
};

describe('buildQuotePayments', () => {
  it('thu quá tổng: còn lại 0, phần quá là thu dư', () => {
    expect(wholePayment(2_484_000, 2_505_600)).toEqual({
      paid: 2_505_600,
      remaining: 0,
      over: 21_600,
    });
  });

  it('xe thường: khách trả toàn bộ, bảo hiểm bằng 0', () => {
    const r = buildQuotePayments({
      insured: false,
      due: { customer: 1_000, insurer: 0, total: 1_000 },
      paid: 400,
    });
    expect(r.customer).toEqual({ paid: 400, remaining: 600, over: 0 });
    expect(r.insurer).toEqual(NONE);
    expect(r.total).toEqual(r.customer);
  });

  it('xe bảo hiểm: dư của khách không che số bảo hiểm còn nợ', () => {
    expect(buildQuotePayments(insured)).toEqual({
      customer: { paid: 2_260_000, remaining: 0, over: 260_000 },
      insurer: { paid: 0, remaining: 2_160_000, over: 0 },
      total: { paid: 2_260_000, remaining: 2_160_000, over: 260_000 },
    });
  });

  it('chưa thu đồng nào: từng bên còn nguyên số phải trả, không cần sổ', () => {
    const r = buildQuotePayments({
      ...insured,
      paid: 0,
      payerCollection: null,
    });
    expect(r.customer?.remaining).toBe(2_000_000);
    expect(r.insurer?.remaining).toBe(2_160_000);
    expect(r.total).toEqual({ paid: 0, remaining: 4_160_000, over: 0 });
  });

  it.each([
    ['không có sổ', { payerCollection: null }],
    [
      'số đang in khác sổ',
      { due: { customer: 2_100_000, insurer: 2_060_000, total: 4_160_000 } },
    ],
  ])('đã thu mà %s: chỉ có số cả phiếu', (_name, over) => {
    expect(buildQuotePayments({ ...insured, ...over })).toEqual({
      customer: null,
      insurer: null,
      total: { paid: 2_260_000, remaining: 1_900_000, over: 0 },
    });
  });
});

const caseOf = (over: Record<string, unknown> = {}) =>
  ({
    caseCode: 'GR-1',
    totalAmountWithTax: 4_160_000,
    vatAmount: 0,
    insurerReceivableAmount: 2_160_000,
    paidAmount: 2_260_000,
    payerCollection,
    quoteDetail: { isInsuranceVehicle: true, insurerName: 'BH A' },
    services: [
      {
        id: '1',
        lineNumber: 1,
        productName: 'Sơn',
        productTypeCode: 'DV',
        quantity: 1,
        unitPrice: 4_160_000,
        amountBeforeTax: 4_160_000,
        externalDeletedAt: null,
      },
    ],
    ...over,
  }) as unknown as CaseDetail;

/** Các dòng của sheet, bỏ ô gộp thừa. */
async function rowsOf(buffer: Buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as never);
  const rows: unknown[][] = [];
  workbook.worksheets[0].eachRow((row) => {
    const values: unknown[] = [];
    row.eachCell((cell) => {
      if ((!cell.isMerged || cell.master === cell) && cell.value !== null)
        values.push(cell.value);
    });
    rows.push(values);
  });
  return (label: string) => rows.find((r) => r.includes(label));
}

describe('ba mẫu Excel in Đã TT, Còn phải TT, Thu dư', () => {
  const settlement = (record: CaseDetail) => {
    const model = buildRepairQuoteModel(record);
    return buildInsuranceSettlementWorkbook(
      model.party,
      model.insurance ?? buildRepairQuoteInsurance(record, model),
    );
  };
  const quote = (record: CaseDetail) =>
    buildRepairQuoteWorkbook(buildRepairQuoteModel(record));

  it.each([
    ['báo giá xe bảo hiểm', quote],
    ['quyết toán lệnh', settlement],
  ])('%s: tách theo từng bên', async (_name, build) => {
    const row = await rowsOf(await build(caseOf()));
    expect(row('Đã TT')).toEqual(['Đã TT', 0, 2_260_000, 0, 2_260_000]);
    expect(row('Còn phải TT')).toEqual([
      'Còn phải TT',
      0,
      0,
      2_160_000,
      2_160_000,
    ]);
    expect(row('Thu dư')).toEqual(['Thu dư', 0, 260_000, 0, 260_000]);
  });

  it('sổ không dùng được: cột từng bên in gạch; không dư thì bỏ dòng Thu dư', async () => {
    const row = await rowsOf(
      await settlement(caseOf({ payerCollection: null })),
    );
    expect(row('Đã TT')).toEqual(['Đã TT', 0, '—', '—', 2_260_000]);
    expect(row('Thu dư')).toBeUndefined();
  });

  it('báo giá xe thường: thu quá thì còn lại 0 và có dòng Thu dư', async () => {
    const plain = (paidAmount: number) =>
      caseOf({
        paidAmount,
        totalAmountWithTax: 2_484_000,
        insurerReceivableAmount: 0,
        payerCollection: null,
        quoteDetail: { isInsuranceVehicle: false },
      });
    const over = await rowsOf(await quote(plain(2_505_600)));
    expect(over('Còn phải TT')).toContain(0);
    expect(over('Thu dư')).toContain(21_600);
    const enough = await rowsOf(await quote(plain(2_484_000)));
    expect(enough('Thu dư')).toBeUndefined();
  });
});
