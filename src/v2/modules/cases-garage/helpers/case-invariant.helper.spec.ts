import {
  classifyV1Differences,
  rowRuleViolations,
  sumOf,
  UNEXPLAINED,
  vnMonthKey,
  type MoneySet,
  type V1DiffSources,
} from './case-invariant.helper';

const done = {
  status: 'COMPLETED',
  revenue: 800,
  cost: 300,
  profit: 500,
  outstandingAmount: 0,
};

const money = (over: Partial<MoneySet> = {}): MoneySet => ({
  total: 1000,
  paid: 250,
  outstanding: 750,
  revenue: 800,
  cost: 300,
  profit: 500,
  ...over,
});

const sources: V1DiffSources = {
  status: 'COMPLETED',
  receipts: 250,
  discount: 100,
  generalCommission: 0,
  ledger: { revenue: 900, cost: 400 },
  headerRevenue: 800,
};

describe('sumOf, vnMonthKey', () => {
  it('coi số trống là 0', () => {
    expect(sumOf([1, null, '2.5'], (v) => v)).toBe(3.5);
  });

  it('xếp tháng theo giờ Việt Nam', () => {
    expect(vnMonthKey(new Date('2026-09-30T18:00:00Z'))).toBe('2026-10');
  });
});

describe('rowRuleViolations', () => {
  it('không báo gì với dòng đúng', () => {
    expect(rowRuleViolations(done)).toEqual([]);
  });

  it('bắt lãi lệch và phiếu hoàn thành thiếu chi phí', () => {
    expect(rowRuleViolations({ ...done, profit: 800 })).toEqual([
      'PROFIT_NOT_REVENUE_MINUS_COST',
    ]);
    expect(rowRuleViolations({ ...done, cost: null, profit: 800 })).toEqual([
      'COMPLETED_WITHOUT_COST',
    ]);
  });

  it('bắt số tiền xuất hiện trước khi hoàn thành', () => {
    expect(rowRuleViolations({ ...done, status: 'QUOTED' })).toEqual([
      'RESULT_BEFORE_COMPLETION',
      'OUTSTANDING_BEFORE_COMPLETION',
    ]);
  });
});

describe('classifyV1Differences', () => {
  it('bỏ qua khoản bằng nhau', () => {
    expect(classifyV1Differences(money(), money(), sources)).toEqual([]);
  });

  it('nhận ra chiết khấu TK 521', () => {
    const v1 = money({ revenue: 900, cost: 400 });

    expect(classifyV1Differences(money(), v1, sources)).toEqual([
      { field: 'revenue', cause: 'DISCOUNT_TK521' },
      { field: 'cost', cause: 'DISCOUNT_TK521' },
    ]);
  });

  it('phiếu chưa hoàn thành chỉ hợp lệ khi V2 để trống', () => {
    const quoted = { ...sources, status: 'QUOTED' };

    expect(
      classifyV1Differences(money({ revenue: null }), money(), quoted),
    ).toEqual([{ field: 'revenue', cause: 'NOT_COMPLETED' }]);
    expect(
      classifyV1Differences(money(), money({ revenue: 1 }), quoted),
    ).toEqual([{ field: 'revenue', cause: UNEXPLAINED }]);
  });

  it('số V2 không khớp nguồn thì không giải thích được', () => {
    const v2 = money({ total: 1, paid: 999, revenue: 1 });

    expect(
      classifyV1Differences(v2, money(), sources).map((d) => d.cause),
    ).toEqual([UNEXPLAINED, UNEXPLAINED, UNEXPLAINED]);
  });

  it('tách riêng trường hợp lãi V1 không bằng doanh thu trừ chi phí', () => {
    expect(
      classifyV1Differences(money(), money({ profit: 900 }), sources),
    ).toEqual([{ field: 'profit', cause: 'V1_PROFIT_NOT_REVENUE_MINUS_COST' }]);
  });

  it('HH chung có ở cả V1 và V2: chỉ còn lệch do chiết khấu', () => {
    const src = { ...sources, generalCommission: 50 };
    const v2 = money({ cost: 350, profit: 450 });
    const v1 = money({ revenue: 900, cost: 450, profit: 450 });

    expect(classifyV1Differences(v2, v1, src)).toEqual([
      { field: 'revenue', cause: 'DISCOUNT_TK521' },
      { field: 'cost', cause: 'DISCOUNT_TK521' },
    ]);
    // Chi phí V2 thiếu phần HH chung thì không giải thích được.
    expect(classifyV1Differences(money({ cost: 300 }), v1, src)).toContainEqual(
      { field: 'cost', cause: UNEXPLAINED },
    );
  });

  it('không có lãi gộp thì doanh thu theo đầu phiếu, chi phí 0', () => {
    const noLedger = { ...sources, ledger: null, discount: 0 };
    const v2 = money({ cost: 0, profit: 800 });

    expect(classifyV1Differences(v2, money(), noLedger)).toEqual([
      { field: 'cost', cause: 'NO_LEDGER' },
      { field: 'profit', cause: 'FOLLOWS_REVENUE_AND_COST' },
    ]);
  });
});
