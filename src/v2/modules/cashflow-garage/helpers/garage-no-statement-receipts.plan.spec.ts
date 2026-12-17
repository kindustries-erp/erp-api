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

describe('planCancelReceipt với phiếu chi', () => {
  const target = {
    caseCode: 'C1',
    voucherCode: 'V1',
    amount: 100,
    voucherType: 'PAYMENT' as const,
  };
  const state = {
    caseCode: 'C1',
    voucherType: 'PAYMENT',
    status: 'PAID',
    amount: 100,
    hasBankStatement: false,
    nativeAllocations: 0,
  };
  it('hủy được phiếu chi đúng loại, từ chối nếu là phiếu thu', () => {
    expect(planCancelReceipt(target, state).action).toBe('CANCEL');
    expect(
      planCancelReceipt(target, { ...state, voucherType: 'RECEIPT' }).action,
    ).toBe('ERROR');
  });
});

describe('danh sách đã duyệt', () => {
  it('mỗi phiếu thu chỉ xuất hiện một lần và số tiền dương', () => {
    const codes = CANCEL_RECEIPT_TARGETS.map((x) => x.voucherCode);
    expect(new Set(codes).size).toBe(codes.length);
    expect(CANCEL_RECEIPT_TARGETS.every((x) => x.amount > 0)).toBe(true);
  });

  it('33 phiếu thu hủy tổng 71.104.716, cộng cặp thu/chi tay 0006; không có phiếu vay vốn', () => {
    const receipts = CANCEL_RECEIPT_TARGETS.filter(
      (x) => x.voucherType !== 'PAYMENT' && x.caseCode !== 'GR-PDV2608-0006',
    );
    expect(receipts).toHaveLength(33);
    expect(receipts.reduce((s, x) => s + x.amount, 0)).toBe(71104716);
    const pair = CANCEL_RECEIPT_TARGETS.filter(
      (x) => x.caseCode === 'GR-PDV2608-0006',
    );
    expect(pair.map((x) => x.voucherType ?? 'RECEIPT').sort()).toEqual([
      'PAYMENT',
      'RECEIPT',
    ]);
    expect(
      CANCEL_RECEIPT_TARGETS.some(
        (x) => x.voucherCode === LOAN_UNLINK_TARGETS[0].voucherCode,
      ),
    ).toBe(false);
  });
});
