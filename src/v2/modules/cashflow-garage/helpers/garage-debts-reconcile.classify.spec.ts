import {
  classifyPayableMismatches,
  classifyReceivableMismatches,
  type ReconcileCaseSource,
  toReconcileCaseSource,
} from './garage-debts-reconcile.classify';
import {
  reconcileRows,
  type ReconcileRow,
} from './garage-debts-reconcile.compare';

const FIELDS = ['cost', 'paid', 'bal'];
type Side = { cost: number; paid: number; bal: number } | null;

const row = (id: string, v1: Side, v2: Side, led: Side): ReconcileRow => {
  const r: ReconcileRow = { case_id: id, code: id };
  for (const [s, v] of Object.entries({ v1, v2, led })) {
    for (const f of FIELDS) r[`${s}_${f}`] = v ? v[f as keyof typeof v] : null;
  }
  return r;
};

const src = (over: Partial<ReconcileCaseSource> = {}): ReconcileCaseSource => ({
  discount: 0,
  costOverride: false,
  commissionLines: false,
  ...over,
});

function classify(
  rows: ReconcileRow[],
  sources: Record<string, ReconcileCaseSource>,
) {
  const { mismatches } = reconcileRows(rows, FIELDS);
  return classifyPayableMismatches(
    mismatches,
    new Map(rows.map((r) => [r.case_id, r])),
    new Map(Object.entries(sources)),
  );
}

const causes = (c: ReturnType<typeof classify>) =>
  c.v1.map((x) => `${x.mismatch.field}:${x.cause}`);

describe('classifyPayableMismatches', () => {
  it('chênh chi phí bằng chiết khấu TK521; còn phải trả theo sau (GR-PDV2607-0032)', () => {
    const v2 = { cost: 17_000_000, paid: 1_793_610, bal: 15_206_390 };
    const c = classify(
      [
        row(
          'A',
          { cost: 19_635_000, paid: 1_793_610, bal: 17_841_390 },
          v2,
          v2,
        ),
      ],
      { A: src({ discount: 2_635_000 }) },
    );
    expect(c.ledger).toEqual([]);
    expect(causes(c)).toEqual(['cost:DISCOUNT_TK521', 'bal:FOLLOWS_COST']);
  });

  it('chi phí sau chiết khấu bằng 0: v2 không có phải trả, đã chi chỉ còn ở V1 (GR-PDV2609-0025)', () => {
    const c = classify(
      [row('A', { cost: 670_000, paid: 5_076_000, bal: 0 }, null, null)],
      { A: src({ discount: 670_000 }) },
    );
    expect(causes(c)).toEqual(['cost:DISCOUNT_TK521', 'paid:FOLLOWS_COST']);
  });

  it('phiếu đã tách hoa hồng: chi vượt NCC tính theo chi phí từng bên (GR-PDV2608-0028)', () => {
    const v2 = { cost: 32_335_000, paid: 32_335_000, bal: 0 };
    const v1 = { cost: 44_402_665, paid: 44_402_665, bal: 0 };
    const c = classify([row('A', v1, v2, v2)], {
      A: src({ discount: 12_067_665, commissionLines: true }),
    });
    expect(causes(c)).toEqual(['cost:DISCOUNT_TK521', 'paid:FOLLOWS_COST']);
  });

  it('đã chi lệch mà phiếu chưa tách hoa hồng và v2 còn phải trả: UNEXPLAINED', () => {
    const v2 = { cost: 1_000_000, paid: 0, bal: 1_000_000 };
    const c = classify(
      [row('A', { cost: 1_500_000, paid: 500_000, bal: 1_000_000 }, v2, v2)],
      { A: src({ discount: 500_000 }) },
    );
    expect(causes(c)).toEqual(['cost:DISCOUNT_TK521', 'paid:UNEXPLAINED']);
  });

  it('chênh chi phí khác chiết khấu: UNEXPLAINED, kéo theo các chỉ tiêu khác', () => {
    const v2 = { cost: 1_000_000, paid: 0, bal: 1_000_000 };
    const c = classify(
      [row('A', { cost: 1_200_000, paid: 0, bal: 1_200_000 }, v2, v2)],
      { A: src({ discount: 100_000 }) },
    );
    expect(causes(c)).toEqual(['cost:UNEXPLAINED', 'bal:UNEXPLAINED']);
  });

  it('chi phí sửa đè ở v2', () => {
    const v2 = { cost: 900_000, paid: 0, bal: 900_000 };
    const c = classify(
      [row('A', { cost: 1_000_000, paid: 0, bal: 1_000_000 }, v2, v2)],
      { A: src({ costOverride: true }) },
    );
    expect(causes(c)).toEqual(['cost:V2_COST_OVERRIDE', 'bal:FOLLOWS_COST']);
  });

  it('sổ nợ khác v2 là lỗi dù V1 = v2', () => {
    const v = { cost: 1_000_000, paid: 0, bal: 1_000_000 };
    const c = classify(
      [row('A', v, v, { cost: 1_000_000, paid: 200_000, bal: 800_000 })],
      { A: src() },
    );
    expect(c.ledger.map((m) => m.field)).toEqual(['paid', 'bal']);
    expect(c.v1).toEqual([]);
  });

  it('vụ không có số nguồn: UNEXPLAINED', () => {
    const v2 = { cost: 1_000_000, paid: 0, bal: 1_000_000 };
    const c = classify(
      [row('A', { cost: 1_500_000, paid: 0, bal: 1_500_000 }, v2, v2)],
      {},
    );
    expect(causes(c)).toEqual(['cost:UNEXPLAINED', 'bal:UNEXPLAINED']);
  });
});

describe('classifyReceivableMismatches', () => {
  it('mọi lệch V1 ↔ v2 là UNEXPLAINED; sổ nợ ≠ v2 tách riêng', () => {
    const { mismatches } = reconcileRows(
      [
        { case_id: 'A', v1_bal: 10, v2_bal: 5, led_bal: 5 },
        { case_id: 'B', v1_bal: 7, v2_bal: 7, led_bal: 3 },
      ],
      ['bal'],
    );
    const c = classifyReceivableMismatches(mismatches);
    expect(c.v1.map((x) => [x.mismatch.caseId, x.cause])).toEqual([
      ['A', 'UNEXPLAINED'],
    ]);
    expect(c.ledger.map((m) => m.caseId)).toEqual(['B']);
  });
});

describe('toReconcileCaseSource', () => {
  it('lấy chiết khấu TK521 từ bút toán', () => {
    expect(
      toReconcileCaseSource({
        journal_items: [
          { TaiKhoanNoCode: '521', ChiPhi: 611_250 },
          { TaiKhoanNoCode: '1541', ChiPhi: 950_000 },
        ],
        cost_override: null,
        commission_lines: true,
      }),
    ).toEqual({
      discount: 611_250,
      costOverride: false,
      commissionLines: true,
    });
    expect(
      toReconcileCaseSource({
        journal_items: null,
        cost_override: true,
        commission_lines: false,
      }).discount,
    ).toBe(0);
  });

  it('lệch V1 ↔ v2 đúng bằng HH chung là GENERAL_COMMISSION, lệch khác vẫn UNEXPLAINED', () => {
    const { mismatches } = reconcileRows(
      [
        { case_id: 'H', v1_bal: 2000000, v2_bal: 0, led_bal: 0 },
        { case_id: 'X', v1_bal: 10, v2_bal: 5, led_bal: 5 },
        { case_id: 'C', v1_bal: 300, v2_bal: 0, led_bal: 0 },
      ],
      ['bal'],
    );
    const c = classifyReceivableMismatches(
      mismatches,
      new Map([
        ['H', 2000000],
        ['X', 3],
        ['C', 2000],
      ]),
    );
    expect(c.v1.map((x) => [x.mismatch.caseId, x.cause])).toEqual([
      ['H', 'GENERAL_COMMISSION'],
      ['X', 'UNEXPLAINED'],
      ['C', 'GENERAL_COMMISSION'],
    ]);
  });
});
