import {
  evaluatePreflight,
  type PreflightFacts,
  REQUIRED_MIGRATIONS,
} from './fix-garage-commission.preflight';

const facts = (over: Partial<PreflightFacts> = {}): PreflightFacts => ({
  appliedMigrations: [...REQUIRED_MIGRATIONS],
  runningSyncs: 0,
  ledgerMismatchCases: 0,
  generalNotBackfilled: 0,
  pendingCommissionVouchers: 0,
  ...over,
});

describe('evaluatePreflight', () => {
  it('đủ điều kiện thì không chặn, không lưu ý', () => {
    expect(evaluatePreflight(facts())).toEqual({ blockers: [], notes: [] });
  });

  it('thiếu migration hoặc đang đồng bộ KGara thì chặn', () => {
    const r = evaluatePreflight(
      facts({ appliedMigrations: [REQUIRED_MIGRATIONS[0]], runningSyncs: 1 }),
    );
    expect(r.blockers).toEqual([
      'Chưa chạy migration CreateCommissionSettlementsGarage20261130150000 (bước migrate).',
      'Có 1 lượt đồng bộ KGara chưa kết thúc; chờ xong rồi chạy các bước ghi.',
    ]);
  });

  it('TK 1543 lệch, chưa backfill, phiếu chi chưa chi chỉ là lưu ý', () => {
    const r = evaluatePreflight(
      facts({
        ledgerMismatchCases: 2,
        generalNotBackfilled: 20,
        pendingCommissionVouchers: 1,
      }),
    );
    expect(r.blockers).toEqual([]);
    expect(r.notes).toHaveLength(3);
    expect(r.notes[1]).toContain('20 phiếu chưa lưu HH chung');
  });
});
