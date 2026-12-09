import {
  planCancelReceipt,
  planLoanUnlink,
  type ReceiptState,
} from './garage-no-statement-receipts.plan';
import {
  CANCEL_RECEIPT_TARGETS,
  LOAN_UNLINK_TARGETS,
} from './garage-no-statement-receipts.targets';

const target = { caseCode: 'GR-1', voucherCode: 'PT-1', amount: 1000 };
const state = (over: Partial<ReceiptState> = {}): ReceiptState => ({
  caseCode: 'GR-1',
  voucherType: 'RECEIPT',
  status: 'PAID',
  amount: 1000,
  hasBankStatement: false,
  nativeAllocations: 0,
  ...over,
});

describe('planCancelReceipt', () => {
  it('hủy phiếu thu đã thu, không sao kê, đúng số tiền', () => {
    expect(planCancelReceipt(target, state())).toEqual({ action: 'CANCEL' });
  });

  it('bỏ qua phiếu đã hủy (chạy lại)', () => {
    expect(planCancelReceipt(target, state({ status: 'CANCELLED' }))).toEqual({
      action: 'SKIP',
      reason: 'Đã hủy',
    });
  });

  it.each([
    ['không thấy phiếu', null],
    ['sai phiếu dịch vụ', state({ caseCode: 'GR-2' })],
    ['phiếu chi', state({ voucherType: 'PAYMENT' })],
    ['dự thu', state({ status: 'EXPECTED' })],
    ['sai số tiền', state({ amount: 999 })],
    ['có phân bổ native', state({ nativeAllocations: 1 })],
    ['đã gắn sao kê', state({ hasBankStatement: true })],
  ])('báo lỗi khi %s', (_name, s) => {
    expect(planCancelReceipt(target, s).action).toBe('ERROR');
  });
});

describe('planLoanUnlink', () => {
  const t = { ...target, bankRef: 'REF', invoiceNo: '1444' };

  it('gỡ phiếu đang gắn sao kê vay vốn', () => {
    expect(planLoanUnlink(t, state({ hasBankStatement: true }), 1)).toEqual({
      action: 'CANCEL',
    });
  });

  it('đã gỡ xong thì bỏ qua; phiếu đã hủy mà còn cấn trừ thì vẫn gỡ cấn trừ', () => {
    expect(planLoanUnlink(t, state({ status: 'CANCELLED' }), 0).action).toBe(
      'SKIP',
    );
    expect(planLoanUnlink(t, state({ status: 'CANCELLED' }), 1).action).toBe(
      'CANCEL',
    );
  });

  it('phiếu không gắn sao kê nào thì lỗi', () => {
    expect(planLoanUnlink(t, state(), 0).action).toBe('ERROR');
  });
});

describe('danh sách đã duyệt', () => {
  it('mỗi phiếu thu chỉ xuất hiện một lần và số tiền dương', () => {
    const codes = CANCEL_RECEIPT_TARGETS.map((x) => x.voucherCode);
    expect(new Set(codes).size).toBe(codes.length);
    expect(CANCEL_RECEIPT_TARGETS.every((x) => x.amount > 0)).toBe(true);
  });

  it('tổng hủy 69.594.516 (32 phiếu), đã loại các phiếu có sao kê khớp; không có 0067, 0006 và phiếu vay vốn', () => {
    const total = CANCEL_RECEIPT_TARGETS.reduce((s, x) => s + x.amount, 0);
    expect(total).toBe(69594516);
    expect(CANCEL_RECEIPT_TARGETS).toHaveLength(32);
    const cases = new Set(CANCEL_RECEIPT_TARGETS.map((x) => x.caseCode));
    expect(cases.has('GR-PDV2607-0067')).toBe(false);
    expect(cases.has('GR-PDV2608-0006')).toBe(false);
    expect(
      CANCEL_RECEIPT_TARGETS.some(
        (x) => x.voucherCode === LOAN_UNLINK_TARGETS[0].voucherCode,
      ),
    ).toBe(false);
  });
});
