import { CaseStatus } from '../entities/case-garage.enums';
import {
  CaseReadWarning,
  resolvePayerSplit,
  resolveReadWarnings,
  summarizeSettlements,
} from './case-settlement.rules';

const receipt = (amount: number, over: Record<string, unknown> = {}) => ({
  settlementType: 'RECEIPT',
  amount: amount.toFixed(2),
  sourceChannel: 'ON_SYSTEM',
  bankTransactionId: null,
  ...over,
});
const payment = (amount: number) => ({ settlementType: 'PAYMENT', amount });
const manual = { sourceChannel: 'OFF_SYSTEM_MANUAL' };
const bank = { bankTransactionId: 'bt1' };

describe('summarizeSettlements', () => {
  it('tách phần bảo hiểm trả (payerType BH) khỏi tổng thu', () => {
    expect(
      summarizeSettlements([
        { ...receipt(100), payerType: 'BH' },
        { ...receipt(40), payerType: 'KH' },
        receipt(10),
      ]),
    ).toMatchObject({ receipts: 150, insurerReceipts: 100 });
  });

  it('cộng riêng thu và chi; không có dòng thì 0', () => {
    expect(
      summarizeSettlements([receipt(100.1), receipt(200.2), payment(50)]),
    ).toEqual({
      receipts: 300.3,
      insurerReceipts: 0,
      payments: 50,
      commissionPaid: 0,
      supplierExcess: 0,
      duplicateReceipt: false,
      paymentAmounts: [50],
    });
    expect(summarizeSettlements([])).toMatchObject({
      receipts: 0,
      payments: 0,
    });
  });

  it('nghi trùng: nhập tay và cấn trừ ngân hàng cùng số tiền', () => {
    const dup = (rows: Parameters<typeof summarizeSettlements>[0]) =>
      summarizeSettlements(rows).duplicateReceipt;
    expect(dup([receipt(500, manual), receipt(500, bank)])).toBe(true);
    expect(dup([receipt(500, manual), receipt(400, bank)])).toBe(false);
    expect(dup([receipt(500, manual), receipt(500, manual)])).toBe(false);
    // Một dòng nhập tay đã gắn giao dịch ngân hàng không tự trùng với chính nó.
    expect(dup([receipt(500, { ...manual, ...bank })])).toBe(false);
  });
});

describe('resolveReadWarnings', () => {
  const sums = summarizeSettlements([payment(1000)]);

  it('phiếu chi bằng tổng phải thu chỉ cảnh báo khi đang chi dư', () => {
    expect(resolveReadWarnings(sums, 1000, 400)).toEqual([
      CaseReadWarning.SUSPECT_PAYMENT_EQUALS_RECEIVABLE,
    ]);
    expect(resolveReadWarnings(sums, 1000, 0)).toEqual([]);
    expect(resolveReadWarnings(sums, 1000, null)).toEqual([]);
    expect(resolveReadWarnings(sums, 900, 400)).toEqual([]);
  });

  it('không có cấn trừ thì không cảnh báo', () => {
    expect(resolveReadWarnings(undefined, 1000, 400)).toEqual([]);
  });
});

describe('resolvePayerSplit', () => {
  const split = (
    settlements: Parameters<typeof resolvePayerSplit>[0]['settlements'],
    over: Partial<Parameters<typeof resolvePayerSplit>[0]> = {},
  ) =>
    resolvePayerSplit({
      status: CaseStatus.COMPLETED,
      totalWithTax: 1000,
      customerDue: 100,
      insurerDue: 900,
      settlements,
      ...over,
    });

  it('chưa hoàn thành thì còn thu từng bên để trống, vẫn nhắc kiểm người trả', () => {
    const result = split([receipt(1000, { payerType: 'KH' })], {
      status: CaseStatus.IN_PROGRESS,
    });
    expect(result.payers.map((p) => p.remaining)).toEqual([null, null]);
    expect(result.checkPayer).toBe(true);
  });

  it('cộng theo payerType đã ghi, không đoán từ tên đối tác; bỏ phiếu chi', () => {
    const result = split([
      receipt(100, { payerType: 'KH', partnerName: 'Bảo hiểm PVI' }),
      receipt(400, { payerType: 'BH' }),
      payment(999),
    ]);
    expect(result.payers).toEqual([
      {
        payer: 'CUSTOMER',
        due: 100,
        collected: 100,
        remaining: 0,
        overCollected: 0,
      },
      {
        payer: 'INSURER',
        due: 900,
        collected: 400,
        remaining: 500,
        overCollected: 0,
      },
    ]);
    expect(result.checkPayer).toBe(false);
  });

  it('một bên thu vượt mà tổng không vượt thì nhắc kiểm tra người trả, không tự bù', () => {
    const result = split([receipt(1000, { payerType: 'KH' })]);
    expect(result.checkPayer).toBe(true);
    expect(result.payers[0]).toMatchObject({ overCollected: 900 });
    expect(result.payers[1]).toMatchObject({ collected: 0, remaining: 900 });
  });

  it('tổng cũng thu vượt thì là thu dư, không phải ghi nhầm người trả', () => {
    expect(split([receipt(1200, { payerType: 'KH' })]).checkPayer).toBe(false);
  });

  it('phần chia không khớp tổng thì không nhắc người trả (đã có cảnh báo phần chia)', () => {
    const result = split([receipt(300, { payerType: 'KH' })], {
      insurerDue: 700,
    });
    expect(result.payers[0]).toMatchObject({ overCollected: 200 });
    expect(result.checkPayer).toBe(false);
  });

  it('chưa có phải thu từng bên thì để trống còn thu và thu dư', () => {
    const result = split([receipt(50, { payerType: 'KH' })], {
      customerDue: null,
      insurerDue: null,
    });
    expect(result.payers[0]).toEqual({
      payer: 'CUSTOMER',
      due: null,
      collected: 50,
      remaining: null,
      overCollected: null,
    });
    expect(result.checkPayer).toBe(false);
  });
});
