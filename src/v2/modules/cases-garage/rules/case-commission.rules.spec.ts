import {
  KGARA_COMMISSION_CASES,
  KGARA_COMMISSION_SPLIT_CASES,
} from '@/kgara-api-core/utils/kgara-commission.cases';
import {
  COMMISSION_NUMBER_PATTERN,
  COMMISSION_SETTLEMENT_TYPES,
  COMMISSION_VOUCHER_CONTENTS,
  KGARA_COMMISSION_KEYS,
  PAYABLE_COMMISSION_KINDS,
} from '@/kgara-api-core/utils/kgara-commission.util';
import { CaseStatus } from '../entities/case-garage.enums';
import {
  CASE_PAYABLE_COMMISSIONS,
  COMMISSION_AMOUNT_PATTERN,
  generalCommissionInCost,
  getCaseCommissions,
  hasDuplicateCommission,
  ledgerCommissionDiffers,
  splitLedgerCommission,
  resolveLedgerCommissionLines,
  unassignedGeneralCommission,
} from './case-commission.rules';

/** Bộ ca dùng chung với V1 để hai bản cho cùng một số. */
describe('getCaseCommissions', () => {
  it.each(KGARA_COMMISSION_CASES)('$name', (c) => {
    const status =
      c.tinhTrangDichVu === 3 ? CaseStatus.COMPLETED : CaseStatus.IN_PROGRESS;
    expect(getCaseCommissions(status, c.rawData)).toEqual(
      c.expected.commissions,
    );
  });

  it('không có payload thì không có hoa hồng', () => {
    expect(getCaseCommissions(CaseStatus.COMPLETED, null)).toEqual({
      general: 0,
      assessor: 0,
      broker: 0,
    });
  });
});

describe('hằng số trùng với V1', () => {
  it('khóa KGara, nội dung phiếu chi, loại ghi nhận và mẫu số', () => {
    expect(COMMISSION_AMOUNT_PATTERN).toBe(COMMISSION_NUMBER_PATTERN);
    expect(CASE_PAYABLE_COMMISSIONS).toEqual(
      PAYABLE_COMMISSION_KINDS.map((kind) => ({
        settlementType: COMMISSION_SETTLEMENT_TYPES[kind],
        rawKey: KGARA_COMMISSION_KEYS[kind],
        voucherContent: COMMISSION_VOUCHER_CONTENTS[kind],
      })),
    );
  });
});

describe('unassignedGeneralCommission', () => {
  it.each(KGARA_COMMISSION_SPLIT_CASES)('$name', (c) => {
    expect(
      unassignedGeneralCommission({
        customerDue: c.split.dueKH,
        insurerDue: c.split.dueBH,
        totalWithTax: c.total,
        general: c.general,
      }),
    ).toBe(c.unassigned);
  });

  it.each([
    [{ customerDue: null, insurerDue: null, totalWithTax: 100 }],
    [{ customerDue: 0, insurerDue: 0, totalWithTax: null }],
  ])('thiếu phần chia hoặc tổng thì 0 (%j)', (input) => {
    expect(unassignedGeneralCommission({ ...input, general: 100 })).toBe(0);
  });
});

describe('generalCommissionInCost', () => {
  it.each([
    [{ kgaraCommissionAmount: '90.00', overrides: {} }, 90],
    [{ kgaraCommissionAmount: '90.00', overrides: { status: {} } }, 90],
    [{ kgaraCommissionAmount: '90.00', overrides: { cost: {} } }, 0],
    [{}, 0],
  ])('%j → %d', (row, expected) => {
    expect(generalCommissionInCost(row)).toBe(expected);
  });
});

describe('splitLedgerCommission', () => {
  it.each([
    [{ assessor: 200, broker: 300 }, 500, { assessor: 200, broker: 300 }],
    [{ assessor: null, broker: 300 }, 300, { assessor: 0, broker: 300 }],
    [{ assessor: null, broker: null }, 0, { assessor: 0, broker: 0 }],
    // Sổ lệch số trên phiếu thì không tách.
    [{ assessor: 200, broker: 300 }, 450, null],
    [null, 500, null],
  ])('%j, TK 1543 %d → %j', (perCase, account, expected) => {
    expect(splitLedgerCommission(perCase, account)).toEqual(expected);
  });
});

describe('resolveLedgerCommissionLines', () => {
  const commissions = { general: 50, assessor: 20, broker: 80 };
  it.each([
    [100, 500, { assessor: 20, broker: 80 }],
    // Hoa hồng bằng đúng số phải trả (lệch trong dung sai) vẫn tách.
    [100, 99, { assessor: 20, broker: 80 }],
    [100, 90, null],
    [70, 500, null],
    [null, 500, null],
  ])('TK 1543 %p, phải trả %p', (account1543, payable, expected) => {
    expect(
      resolveLedgerCommissionLines({ commissions, account1543, payable }),
    ).toEqual(expected);
  });

  it('không có hoa hồng thì không tách', () => {
    expect(
      resolveLedgerCommissionLines({
        commissions: { general: 50, assessor: 0, broker: 0 },
        account1543: 0,
        payable: 500,
      }),
    ).toBeNull();
  });
});

describe('cảnh báo hoa hồng', () => {
  const of = (general: number, assessor: number, broker: number) => ({
    general,
    assessor,
    broker,
  });

  it.each([
    [of(500, 0, 500), true],
    [of(500, 500, 0), true],
    [of(500, 200, 300), false],
    [of(0, 500, 500), false],
    [of(0, 0, 0), false],
  ])('trùng số %j → %s', (c, expected) => {
    expect(hasDuplicateCommission(c)).toBe(expected);
  });

  it.each([
    [of(0, 200, 300), 500, false],
    [of(900, 200, 300), 501, false],
    [of(0, 200, 300), 300, true],
    [of(0, 0, 0), 300, true],
  ])('TK 1543: %j, sổ %d → %s', (c, account, expected) => {
    expect(ledgerCommissionDiffers(c, account)).toBe(expected);
  });
});
