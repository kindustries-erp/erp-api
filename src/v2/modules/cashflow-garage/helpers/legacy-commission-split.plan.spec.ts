import {
  autoSplitInserts,
  classifyLegacyCommissionCase,
  type LegacySplitCase,
  summarizeSplit,
} from './legacy-commission-split.plan';

const BASE = '2026-07-01';

const make = (over: Partial<LegacySplitCase> = {}): LegacySplitCase => ({
  caseId: 'c1',
  code: 'GR-PDV2610-0001',
  plate: '30A-12345',
  completedOn: '2026-10-05',
  excluded: false,
  dues: { general: 0, assessor: 0, broker: 0 },
  payableCost: 0,
  regularPaid: 0,
  commissionVouchers: {},
  settlements: [],
  ledgerLines: 1,
  ledgerBalance: 0,
  ...over,
});

describe('classifyLegacyCommissionCase', () => {
  it('GR-PDV2610-0001: môi giới trả hết bằng phiếu 6.1 → DONE, NCC còn nợ không ảnh hưởng', () => {
    const [d] = classifyLegacyCommissionCase(
      make({
        dues: { general: 0, assessor: 0, broker: 21_875_000 },
        payableCost: 136_170_000,
        regularPaid: 64_722_600,
        commissionVouchers: { '6.1. HH môi giới': 21_875_000 },
        ledgerBalance: 49_572_400,
      }),
      BASE,
    );
    expect(d).toMatchObject({
      type: 'BROKER',
      status: 'DONE',
      settled: 21_875_000,
      remaining: 0,
    });
  });

  it('GR-PDV2611-0022: môi giới xong bằng phiếu 6.1, NCC trả dư → thêm dòng SUPPLIER_OVERPAID', () => {
    const rows = classifyLegacyCommissionCase(
      make({
        code: 'GR-PDV2611-0022',
        dues: { general: 0, assessor: 0, broker: 2_375_800 },
        payableCost: 10_000_000,
        regularPaid: 8_001_600,
        commissionVouchers: { '6.1. HH môi giới': 2_375_800 },
      }),
      BASE,
    );
    expect(rows.map((r) => [r.type, r.status, r.reason])).toEqual([
      ['BROKER', 'DONE', null],
      [null, 'REVIEW', 'SUPPLIER_OVERPAID'],
    ]);
    expect(rows[1].overpaid).toBe(377_400);
  });

  it('phiếu đã trả hết, sổ nợ hết → AUTO_SPLIT phần môi giới còn lại', () => {
    const [d] = classifyLegacyCommissionCase(
      make({
        dues: { general: 0, assessor: 0, broker: 3_000_000 },
        payableCost: 20_000_000,
        regularPaid: 19_000_000,
        commissionVouchers: { '6.1. HH môi giới': 1_000_000 },
      }),
      BASE,
    );
    expect(d).toMatchObject({
      status: 'AUTO_SPLIT',
      settled: 1_000_000,
      remaining: 2_000_000,
    });
  });

  it('cả giám định viên và môi giới cùng tự tách khi tiền chi thường đủ', () => {
    const rows = classifyLegacyCommissionCase(
      make({
        dues: { general: 0, assessor: 500_000, broker: 1_500_000 },
        payableCost: 10_000_000,
        regularPaid: 10_000_000,
      }),
      BASE,
    );
    expect(rows.map((r) => [r.type, r.status, r.remaining])).toEqual([
      ['BROKER', 'AUTO_SPLIT', 1_500_000],
      ['ASSESSOR', 'AUTO_SPLIT', 500_000],
    ]);
  });

  it('trả một phần → REVIEW PARTIAL; chưa trả → UNPAID', () => {
    const dues = { general: 0, assessor: 0, broker: 1_000_000 };
    expect(
      classifyLegacyCommissionCase(
        make({ dues, payableCost: 5_000_000, regularPaid: 2_000_000 }),
        BASE,
      )[0],
    ).toMatchObject({ status: 'REVIEW', reason: 'PARTIAL' });
    expect(
      classifyLegacyCommissionCase(
        make({ dues, payableCost: 5_000_000 }),
        BASE,
      )[0],
    ).toMatchObject({ status: 'REVIEW', reason: 'UNPAID' });
  });

  it('V1 đã trả hết nhưng sổ nợ còn hoặc không có dòng → REVIEW', () => {
    const c = {
      dues: { general: 0, assessor: 0, broker: 1_000_000 },
      payableCost: 5_000_000,
      regularPaid: 5_000_000,
    };
    expect(
      classifyLegacyCommissionCase(
        make({ ...c, ledgerBalance: 300_000 }),
        BASE,
      )[0].reason,
    ).toBe('LEDGER_OPEN');
    expect(
      classifyLegacyCommissionCase(make({ ...c, ledgerLines: 0 }), BASE)[0]
        .reason,
    ).toBe('NO_LEDGER');
  });

  it('NCC trả dư thì loại còn lại vào danh sách, không tự tách', () => {
    const rows = classifyLegacyCommissionCase(
      make({
        dues: { general: 0, assessor: 0, broker: 1_000_000 },
        payableCost: 5_000_000,
        regularPaid: 5_500_000,
      }),
      BASE,
    );
    expect(rows.map((r) => r.reason)).toEqual([
      'SUPPLIER_OVERPAID',
      'SUPPLIER_OVERPAID',
    ]);
    expect(rows[1].overpaid).toBe(500_000);
  });

  it('tiền chi thường không đủ chứa hoa hồng (phiếu chi hoa hồng loại khác bù) → REGULAR_SHORT', () => {
    const [broker] = classifyLegacyCommissionCase(
      make({
        dues: { general: 0, assessor: 2_000_000, broker: 2_000_000 },
        payableCost: 10_000_000,
        regularPaid: 6_000_000,
        commissionVouchers: { '6.2. HH giám định viên': 4_000_000 },
      }),
      BASE,
    );
    expect(broker).toMatchObject({
      type: 'BROKER',
      status: 'REVIEW',
      reason: 'REGULAR_SHORT',
    });
  });

  it('HH chung chưa có phiếu 6.3 luôn vào danh sách; đủ phiếu 6.3 thì DONE', () => {
    const dues = { general: 9_302_000, assessor: 0, broker: 0 };
    expect(
      classifyLegacyCommissionCase(
        make({ dues, payableCost: 50_000_000, regularPaid: 50_000_000 }),
        BASE,
      )[0],
    ).toMatchObject({ status: 'REVIEW', reason: 'GENERAL_UNKNOWN' });
    expect(
      classifyLegacyCommissionCase(
        make({ dues, commissionVouchers: { '6.3. HH chung': 9_302_000 } }),
        BASE,
      )[0].status,
    ).toBe('DONE');
  });

  it('trước mốc 07 và vụ bị loại khỏi công nợ: bỏ qua, không có dòng chi dư', () => {
    const c = {
      dues: { general: 100, assessor: 0, broker: 1_000_000 },
      payableCost: 1_000,
      regularPaid: 5_000,
    };
    expect(
      classifyLegacyCommissionCase(
        make({ ...c, completedOn: '2026-06-30' }),
        BASE,
      ).map((r) => r.status),
    ).toEqual(['BEFORE_BASELINE', 'BEFORE_BASELINE']);
    expect(
      classifyLegacyCommissionCase(make({ ...c, excluded: true }), BASE).map(
        (r) => r.status,
      ),
    ).toEqual(['EXCLUDED', 'EXCLUDED']);
    expect(
      classifyLegacyCommissionCase(
        make({ ...c, excluded: true, completedOn: '2026-06-30' }),
        BASE,
      )[0].status,
    ).toBe('BEFORE_BASELINE');
  });

  it('chạy lại sau khi đã ghi khoản AUTO_SPLIT → DONE (không ghi trùng)', () => {
    const [d] = classifyLegacyCommissionCase(
      make({
        dues: { general: 0, assessor: 0, broker: 3_000_000 },
        payableCost: 20_000_000,
        regularPaid: 20_000_000,
        settlements: [
          {
            type: 'BROKER',
            method: 'WITHIN_PAID',
            source: 'AUTO_SPLIT',
            amount: 3_000_000,
          },
        ],
      }),
      BASE,
    );
    expect(d.status).toBe('DONE');
  });

  it('không có hoa hồng → không dòng nào', () => {
    expect(
      classifyLegacyCommissionCase(make({ regularPaid: 9 }), BASE),
    ).toEqual([]);
  });
});

describe('summarizeSplit, autoSplitInserts', () => {
  const rows = [
    ...classifyLegacyCommissionCase(
      make({
        caseId: 'a',
        dues: { general: 0, assessor: 0, broker: 1_000 },
        payableCost: 5_000,
        regularPaid: 5_000,
      }),
      BASE,
    ),
    ...classifyLegacyCommissionCase(
      make({
        caseId: 'b',
        dues: { general: 0, assessor: 0, broker: 2_000 },
        payableCost: 5_000,
        regularPaid: 5_000,
      }),
      BASE,
    ),
  ];

  it('gom theo trạng thái và loại', () => {
    expect(summarizeSplit(rows)).toEqual([
      { status: 'AUTO_SPLIT', type: 'BROKER', cases: 2, amount: 3_000 },
    ]);
  });

  it('bỏ vụ đã có khoản AUTO_SPLIT cùng loại', () => {
    expect(autoSplitInserts(rows, new Set(['a|BROKER']))).toEqual([
      { caseId: 'b', type: 'BROKER', amount: 2_000 },
    ]);
  });
});
