import { CaseStatus } from '../entities/case-garage.enums';
import {
  resolveLedgerCollection,
  resolvePayerMoney,
} from './case-receivable-ledger.rules';

const TOTAL = 5_400_000;
const PAID = 3_500_000;
const ledger = {
  original: TOTAL,
  settled: PAID,
  overCollected: 260_000,
  customerOutstanding: 0,
  insurerOutstanding: 2_160_000,
  insurerOriginal: 2_160_000,
  insurerSettled: 0,
  insurerOverCollected: 0,
};
const DONE = CaseStatus.COMPLETED;
const whole = { outstanding: 1_900_000, overCollected: 0, byPayer: null };

describe('resolveLedgerCollection', () => {
  it('tính riêng từng bên, và đã thu + còn thu − thu dư = tổng phải thu', () => {
    const r = resolveLedgerCollection(DONE, TOTAL, PAID, ledger);
    expect(r).toEqual({
      paid: PAID,
      outstanding: 2_160_000,
      overCollected: 260_000,
      byPayer: { customer: 0, insurer: 2_160_000 },
    });
    expect(r.paid + r.outstanding! - r.overCollected).toBe(TOTAL);
  });

  it.each([
    ['không có khoản nợ', undefined],
    ['số gốc lệch tổng phiếu', { ...ledger, original: TOTAL + 2 }],
    ['đã tất toán lệch số đã thu', { ...ledger, settled: PAID - 2 }],
  ])('%s thì tính trên cả phiếu', (_name, value) => {
    expect(resolveLedgerCollection(DONE, TOTAL, PAID, value)).toMatchObject(
      whole,
    );
  });

  it('lệch làm tròn 1 đồng vẫn dùng sổ', () => {
    const near = { ...ledger, original: TOTAL - 1 };
    expect(resolveLedgerCollection(DONE, TOTAL, PAID, near).overCollected).toBe(
      260_000,
    );
  });

  it('chưa hoàn thành: còn thu để trống, thu dư vẫn theo sổ', () => {
    expect(
      resolveLedgerCollection(CaseStatus.IN_PROGRESS, TOTAL, PAID, ledger),
    ).toMatchObject({
      outstanding: null,
      overCollected: 260_000,
      byPayer: null,
    });
  });
});

describe('resolvePayerMoney', () => {
  it('tách phải thu, đã thu, còn thu, thu dư từng bên', () => {
    expect(resolvePayerMoney(TOTAL, PAID, ledger)).toEqual({
      customer: {
        due: 3_240_000,
        paid: PAID,
        outstanding: 0,
        overCollected: 260_000,
      },
      insurer: {
        due: 2_160_000,
        paid: 0,
        outstanding: 2_160_000,
        overCollected: 0,
      },
    });
  });

  it('không có khoản nợ hoặc sổ lệch thì null', () => {
    expect(resolvePayerMoney(TOTAL, PAID)).toBeNull();
    expect(resolvePayerMoney(TOTAL + 2, PAID, ledger)).toBeNull();
    expect(resolvePayerMoney(TOTAL, PAID - 2, ledger)).toBeNull();
  });
});
