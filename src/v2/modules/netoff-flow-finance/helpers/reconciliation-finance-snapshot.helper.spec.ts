import {
  buildReconSnapshot,
  squashText,
} from './reconciliation-finance-snapshot.helper';

const source = {
  id: 'v1',
  code: 'BNK-1',
  date: '2026-01-05',
  description: 'CK',
  counterparty: 'A',
  money_in: 0,
  money_out: 1000,
  partner_id: 'p2',
  classification: null,
  purpose: null,
  branch_ids: [],
  note: '  ',
};

describe('buildReconSnapshot', () => {
  it('mỗi cặp một dòng, nhãn trùng được đánh số, tính đã cấn và còn lại', () => {
    const built = buildReconSnapshot({
      sources: [source],
      pairs: ['i1', 'i2'].map((target) => ({
        source_id: 'v1',
        target_id: target,
        amount: 100.1,
        ids: [target],
        note: null,
      })),
      invoices: [],
      partners: [
        { id: 'p1', label: 'Công ty A' },
        { id: 'p2', label: 'Công  ty A' },
      ],
      branches: [],
    });
    expect(built.sheet).toHaveLength(2);
    expect(built.sheet[0]).toMatchObject({
      netted: 200.2,
      remaining: 799.8,
      partner: 'Công ty A (2)',
    });
    expect(built.snapshot.entities.v1.direction).toBe('OUT');
    expect(built.snapshot.rows[0].fields.note).toBeNull();
    expect(squashText('  a \n b ')).toBe('a b');
  });
});
