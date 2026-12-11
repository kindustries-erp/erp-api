import {
  planDuplicateCancellations,
  type DuplicateTarget,
  type VoucherRow,
} from './garage-duplicate-receipts.plan';
import { DUPLICATE_RECEIPT_TARGETS } from './garage-duplicate-receipts.targets';

const row = (over: Partial<VoucherRow>): VoucherRow => ({
  id: 'id',
  voucherCode: 'V',
  voucherType: 'RECEIPT',
  status: 'PAID',
  amount: 100,
  isDeleted: false,
  caseCode: 'C1',
  caseStatus: 'COMPLETED',
  erpBankTransactionId: null,
  ...over,
});

const target: DuplicateTarget = {
  voucherCode: 'DUP',
  caseCode: 'C1',
  voucherType: 'RECEIPT',
  amount: 100,
  keepVoucherCode: 'KEEP',
};

const keep = row({
  id: 'k',
  voucherCode: 'KEEP',
  erpBankTransactionId: 'bank-1',
});
const dup = row({ id: 'd', voucherCode: 'DUP' });

describe('planDuplicateCancellations', () => {
  it('hủy phiếu trùng khi phiếu giữ còn hiệu lực và đã gắn sao kê', () => {
    const [item] = planDuplicateCancellations([target], [dup, keep]);
    expect(item.action).toBe('CANCEL');
  });

  it('idempotent: phiếu đã CANCELLED thì bỏ qua, không lỗi', () => {
    const [item] = planDuplicateCancellations(
      [target],
      [row({ id: 'd', voucherCode: 'DUP', status: 'CANCELLED' }), keep],
    );
    expect(item.action).toBe('SKIP_ALREADY');
  });

  it.each([
    ['không thấy phiếu', [keep]],
    ['sai phiếu dịch vụ', [row({ voucherCode: 'DUP', caseCode: 'C9' }), keep]],
    ['sai số tiền', [row({ voucherCode: 'DUP', amount: 101 }), keep]],
    [
      'sai loại phiếu',
      [row({ voucherCode: 'DUP', voucherType: 'PAYMENT' }), keep],
    ],
    ['phiếu đã xóa', [row({ voucherCode: 'DUP', isDeleted: true }), keep]],
    [
      'trạng thái chưa thu (EXPECTED)',
      [row({ voucherCode: 'DUP', status: 'EXPECTED' }), keep],
    ],
  ])('từ chối khi %s', (_name, rows) => {
    const [item] = planDuplicateCancellations([target], rows as VoucherRow[]);
    expect(item.action).toBe('ERROR');
  });

  it('từ chối khi phiếu giữ thiếu, đã hủy, chưa gắn sao kê hoặc khác phiếu dịch vụ', () => {
    const cases: VoucherRow[][] = [
      [dup],
      [dup, { ...keep, status: 'CANCELLED' }],
      [dup, { ...keep, erpBankTransactionId: null }],
      [dup, { ...keep, caseCode: 'C2' }],
    ];
    for (const rows of cases) {
      expect(planDuplicateCancellations([target], rows)[0].action).toBe(
        'ERROR',
      );
    }
  });

  it('cho phép phiếu giữ ở phiếu dịch vụ khác khi đánh dấu keepInOtherCase', () => {
    const [item] = planDuplicateCancellations(
      [{ ...target, keepInOtherCase: true }],
      [dup, { ...keep, caseCode: 'C2' }],
    );
    expect(item.action).toBe('CANCEL');
  });

  it('chỉ nhận phiếu nằm trong danh sách: phiếu ngoài danh sách không bao giờ được lập kế hoạch', () => {
    const other = row({ id: 'x', voucherCode: 'OTHER' });
    const plan = planDuplicateCancellations([target], [dup, keep, other]);
    expect(plan.map((p) => p.target.voucherCode)).toEqual(['DUP']);
  });
});

describe('planDuplicateCancellations: phiếu trên phiếu dịch vụ đã hủy (onCancelledCase)', () => {
  const orphan: DuplicateTarget = {
    voucherCode: 'ORPHAN',
    caseCode: 'C1',
    voucherType: 'PAYMENT',
    amount: 100,
    onCancelledCase: true,
  };

  it('hủy khi phiếu dịch vụ CANCELLED, không cần phiếu giữ', () => {
    const [item] = planDuplicateCancellations(
      [orphan],
      [
        row({
          id: 'o',
          voucherCode: 'ORPHAN',
          voucherType: 'PAYMENT',
          caseStatus: 'CANCELLED',
        }),
      ],
    );
    expect(item.action).toBe('CANCEL');
  });

  it('lỗi khi phiếu dịch vụ chưa hủy', () => {
    const [item] = planDuplicateCancellations(
      [orphan],
      [
        row({
          id: 'o',
          voucherCode: 'ORPHAN',
          voucherType: 'PAYMENT',
          caseStatus: 'COMPLETED',
        }),
      ],
    );
    expect(item.action).toBe('ERROR');
    expect(item.reason).toContain('CANCELLED');
  });

  it('idempotent: đã CANCELLED thì bỏ qua', () => {
    const [item] = planDuplicateCancellations(
      [orphan],
      [
        row({
          id: 'o',
          voucherCode: 'ORPHAN',
          voucherType: 'PAYMENT',
          status: 'CANCELLED',
          caseStatus: 'CANCELLED',
        }),
      ],
    );
    expect(item.action).toBe('SKIP_ALREADY');
  });

  it('không cờ mà thiếu phiếu giữ thì lỗi', () => {
    const [item] = planDuplicateCancellations(
      [{ ...orphan, onCancelledCase: false }],
      [row({ voucherCode: 'ORPHAN', voucherType: 'PAYMENT' })],
    );
    expect(item.action).toBe('ERROR');
  });
});

describe('DUPLICATE_RECEIPT_TARGETS (danh sách đã duyệt)', () => {
  it('12 phiếu: 10 thu + 2 chi, mã duy nhất', () => {
    const codes = DUPLICATE_RECEIPT_TARGETS.map((t) => t.voucherCode);
    expect(new Set(codes).size).toBe(12);
    expect(
      DUPLICATE_RECEIPT_TARGETS.filter((t) => t.voucherType === 'RECEIPT'),
    ).toHaveLength(10);
    expect(
      DUPLICATE_RECEIPT_TARGETS.filter((t) => t.voucherType === 'PAYMENT'),
    ).toHaveLength(2);
  });

  it('tổng khớp plan: thu 110.845.790, chi 12.895.420', () => {
    const sum = (type: string) =>
      DUPLICATE_RECEIPT_TARGETS.filter((t) => t.voucherType === type).reduce(
        (s, t) => s + t.amount,
        0,
      );
    expect(sum('RECEIPT')).toBe(110845790);
    expect(sum('PAYMENT')).toBe(12895420);
  });

  it('cặp thu/chi của GR-PDV2606-0007 cùng số tiền (ròng bằng 0)', () => {
    const pair = DUPLICATE_RECEIPT_TARGETS.filter(
      (t) => t.caseCode === 'GR-PDV2606-0007',
    );
    expect(pair.map((t) => t.amount)).toEqual([12722400, 12722400]);
    expect(pair.map((t) => t.voucherType).sort()).toEqual([
      'PAYMENT',
      'RECEIPT',
    ]);
  });
});
