import {
  DISCOUNT_RECEIPT_TARGETS,
  planDiscountReceipt,
  type DiscountReceiptState,
} from './garage-discount-receipts.plan';

const cancelTarget = DISCOUNT_RECEIPT_TARGETS[0];
const shrinkTarget = DISCOUNT_RECEIPT_TARGETS[3];

const stateOf = (
  target: typeof cancelTarget,
  patch: Partial<DiscountReceiptState> = {},
): DiscountReceiptState => ({
  caseCode: target.caseCode,
  source: 'LEGACY',
  status: 'PAID',
  amount: target.fromAmount,
  bankTxnId: null,
  settlementCount: 1,
  settlementAmount: target.fromAmount,
  nativeAllocations: 0,
  ...patch,
});

describe('planDiscountReceipt', () => {
  it('toAmount 0 thì hủy, khác 0 thì giảm', () => {
    expect(planDiscountReceipt(cancelTarget, stateOf(cancelTarget))).toEqual({
      action: 'CANCEL',
    });
    expect(planDiscountReceipt(shrinkTarget, stateOf(shrinkTarget))).toEqual({
      action: 'SHRINK',
    });
  });

  it('đã làm rồi thì bỏ qua', () => {
    expect(
      planDiscountReceipt(
        cancelTarget,
        stateOf(cancelTarget, { status: 'CANCELLED', settlementCount: 0 }),
      ),
    ).toEqual({ action: 'SKIP' });
    expect(
      planDiscountReceipt(
        shrinkTarget,
        stateOf(shrinkTarget, {
          amount: shrinkTarget.toAmount,
          settlementAmount: shrinkTarget.toAmount,
        }),
      ),
    ).toEqual({ action: 'SKIP' });
  });

  it.each<Partial<DiscountReceiptState>>([
    { amount: 1 },
    { status: 'EXPECTED' },
    { bankTxnId: 'x' },
    { source: 'NATIVE' },
    { settlementCount: 2 },
    { nativeAllocations: 1 },
    { caseCode: 'GR-KHAC' },
  ])('chặn khi dữ liệu khác mong đợi: %o', (patch) => {
    expect(
      planDiscountReceipt(shrinkTarget, stateOf(shrinkTarget, patch)).action,
    ).toBe('ERROR');
  });

  it('chặn khi không thấy phiếu; tổng số gỡ đúng 11.901.520', () => {
    expect(planDiscountReceipt(cancelTarget, null).action).toBe('ERROR');
    expect(
      DISCOUNT_RECEIPT_TARGETS.reduce(
        (s, t) => s + t.fromAmount - t.toAmount,
        0,
      ),
    ).toBe(11901520);
  });
});
