import {
  type CommissionLedgerFacts,
  commissionLedgerViolations,
  hashLedgerSnapshot,
  planLedgerRestore,
} from './legacy-commission-ledger.plan';

const BASE = '2026-07-01';

const facts = (
  over: Partial<CommissionLedgerFacts> = {},
): CommissionLedgerFacts => ({
  code: 'GR-PDV2610-0001',
  completedOn: '2026-10-05',
  dues: { BROKER: 21_875_000, ASSESSOR: 0, GENERAL: 0 },
  lines: { BROKER: { original: 21_875_000, settled: 21_875_000 } },
  added: { BROKER: 21_875_000, ASSESSOR: 0 },
  within: { BROKER: 0, ASSESSOR: 0, GENERAL: 0 },
  settlementTotals: { BROKER: 0, ASSESSOR: 0, GENERAL: 0 },
  hasAutoSplit: false,
  payableBalance: 49_572_400,
  ...over,
});

describe('commissionLedgerViolations', () => {
  it('GR-PDV2610-0001 sau D13: dòng môi giới trả đủ bằng phiếu 6.1 → không vi phạm', () => {
    expect(commissionLedgerViolations(facts(), BASE)).toEqual([]);
  });

  it('dòng hoa hồng sai gốc, trả vượt hoặc thiếu so với nguồn', () => {
    expect(
      commissionLedgerViolations(
        facts({
          lines: { BROKER: { original: 20_000_000, settled: 20_000_000 } },
        }),
        BASE,
      ),
    ).toEqual(['LINE_NOT_DUE']);
    expect(
      commissionLedgerViolations(
        facts({ added: { BROKER: 1_000_000, ASSESSOR: 0 } }),
        BASE,
      ),
    ).toEqual(['LINE_SETTLED_OVER']);
    expect(
      commissionLedgerViolations(
        facts({
          lines: { BROKER: { original: 21_875_000, settled: 0 } },
        }),
        BASE,
      ),
    ).toEqual(['LINE_SETTLED_UNDER']);
  });

  it('WITHIN cộng phiếu chi chặn trên bằng gốc', () => {
    expect(
      commissionLedgerViolations(
        facts({
          within: { BROKER: 21_875_000, ASSESSOR: 0, GENERAL: 0 },
          settlementTotals: { BROKER: 21_875_000, ASSESSOR: 0, GENERAL: 0 },
        }),
        BASE,
      ),
    ).toEqual([]);
  });

  it('trước mốc không được có dòng hoa hồng hay khoản ghi nhận', () => {
    expect(
      commissionLedgerViolations(
        facts({
          completedOn: '2026-06-30',
          settlementTotals: { BROKER: 0, ASSESSOR: 0, GENERAL: 100 },
          dues: { BROKER: 21_875_000, ASSESSOR: 0, GENERAL: 100 },
        }),
        BASE,
      ),
    ).toEqual(['LINE_BEFORE_BASELINE', 'SETTLEMENT_BEFORE_BASELINE']);
  });

  it('khoản ghi nhận vượt hoa hồng; vụ tự tách mà sổ nợ còn phải trả', () => {
    expect(
      commissionLedgerViolations(
        facts({
          lines: {},
          settlementTotals: { BROKER: 0, ASSESSOR: 0, GENERAL: 500 },
        }),
        BASE,
      ),
    ).toEqual(['SETTLEMENT_OVER_DUE']);
    expect(
      commissionLedgerViolations(facts({ hasAutoSplit: true }), BASE),
    ).toEqual(['AUTO_SPLIT_STILL_OWED']);
  });
});

describe('hashLedgerSnapshot, planLedgerRestore', () => {
  const rows = [{ debt: { id: 'd1', balance_amount: 1 }, allocations: [] }];

  it('cùng dữ liệu cùng hash, khác dữ liệu khác hash', () => {
    expect(hashLedgerSnapshot(rows)).toBe(hashLedgerSnapshot([...rows]));
    expect(hashLedgerSnapshot(rows)).not.toBe(
      hashLedgerSnapshot([
        { debt: { id: 'd1', balance_amount: 2 }, allocations: [] },
      ]),
    );
  });

  it('chỉ khôi phục vụ còn đúng hash sau bước ledger', () => {
    const backup = [
      { caseId: 'a', code: 'A', before: [], afterHash: 'h1' },
      { caseId: 'b', code: 'B', before: [], afterHash: 'h2' },
    ];
    const plan = planLedgerRestore(backup, (id) => (id === 'a' ? 'h1' : 'x'));
    expect(plan.restorable.map((c) => c.code)).toEqual(['A']);
    expect(plan.changed.map((c) => c.code)).toEqual(['B']);
  });
});
