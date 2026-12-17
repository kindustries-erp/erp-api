import {
  buildBackfillRecord,
  buildRestoreSql,
  buildUnchangedColumnsSql,
  classifyRestoreRow,
  parseBackfillRecord,
  planRestoreGate,
} from './case-backfill-restore.plan';
import {
  CASE_QUOTE_COLUMNS,
  LINE_QUOTE_COLUMNS,
} from './case-quote-backfill.plan';

const ID_A = '00000000-0000-4000-8000-000000000001';
const ID_B = '00000000-0000-4000-8000-000000000002';

const row = (
  columns: Record<string, string>,
  id: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  ...Object.fromEntries(Object.values(columns).map((c) => [c, null])),
  source_snapshot: { a: 1 },
  ...extra,
});

const meta = {
  database: 'erp_demo',
  createdAt: new Date('2026-11-30T00:00:00Z'),
};

describe('buildBackfillRecord', () => {
  it('giữ cả dòng chỉ đổi source_snapshot, bỏ dòng không đổi', () => {
    const before = [
      row(CASE_QUOTE_COLUMNS, ID_A),
      row(CASE_QUOTE_COLUMNS, ID_B),
    ];
    const after = [
      row(CASE_QUOTE_COLUMNS, ID_A, {
        source_snapshot: { a: 1, vatAmount: null },
      }),
      row(CASE_QUOTE_COLUMNS, ID_B),
    ];

    const record = buildBackfillRecord(
      meta,
      { before, after },
      { before: [], after: [] },
    );

    expect(record.cases.map((r) => r.id)).toEqual([ID_A]);
    expect(record.cases[0].source_snapshot).toEqual({ a: 1 });
    expect(record.cases[0].after.source_snapshot).toEqual({
      a: 1,
      vatAmount: null,
    });
    expect(record.version).toBe(3);
    expect(record.database).toBe('erp_demo');
  });

  it('thứ tự khóa trong jsonb khác nhau không tính là đổi', () => {
    const before = [
      row(CASE_QUOTE_COLUMNS, ID_A, { source_snapshot: { a: 1, b: 2 } }),
    ];
    const after = [
      row(CASE_QUOTE_COLUMNS, ID_A, { source_snapshot: { b: 2, a: 1 } }),
    ];

    const record = buildBackfillRecord(
      meta,
      { before, after },
      { before: [], after: [] },
    );

    expect(record.cases).toEqual([]);
  });

  it('báo lỗi khi thiếu dòng sau khi ghi', () => {
    expect(() =>
      buildBackfillRecord(
        meta,
        { before: [row(CASE_QUOTE_COLUMNS, ID_A)], after: [] },
        { before: [], after: [] },
      ),
    ).toThrow(ID_A);
  });
});

describe('parseBackfillRecord', () => {
  it('đọc file bản hiện hành', () => {
    const record = buildBackfillRecord(
      meta,
      {
        before: [row(CASE_QUOTE_COLUMNS, ID_A)],
        after: [row(CASE_QUOTE_COLUMNS, ID_A, { revenue: '10' })],
      },
      { before: [], after: [] },
    );

    const parsed = parseBackfillRecord(JSON.parse(JSON.stringify(record)));

    expect(parsed.database).toBe('erp_demo');
    expect(parsed.cases[0].after?.revenue).toBe('10');
    expect(parsed.cases[0].defaulted).toEqual([]);
  });

  const withoutCommission = (id: string, extra: object = {}) => {
    const { kgara_commission_amount: _dropped, ...rest } = row(
      CASE_QUOTE_COLUMNS,
      id,
      extra as Record<string, unknown>,
    ) as Record<string, unknown>;
    return rest as { id: string };
  };

  it('file ghi trước khi có cột HH chung: điền mặc định của migration cho cả giá trị cũ và sau', () => {
    const parsed = parseBackfillRecord({
      version: 2,
      database: 'erp_demo',
      cases: [{ ...withoutCommission(ID_A), after: withoutCommission(ID_A) }],
      lines: [row(LINE_QUOTE_COLUMNS, ID_B)],
    });

    expect(parsed.cases[0].old.kgara_commission_amount).toBe('0.00');
    expect(parsed.cases[0].after?.kgara_commission_amount).toBe('0.00');
    expect(parsed.cases[0].defaulted).toEqual(['kgara_commission_amount']);
    expect(parsed.lines[0].defaulted).toEqual([]);
  });

  it('file cũ đã có cột thì giữ số trong file; chỉ một phía có cột thì từ chối', () => {
    const kept = parseBackfillRecord({
      cases: [row(CASE_QUOTE_COLUMNS, ID_A, { kgara_commission_amount: '5' })],
      lines: [],
    });
    expect(kept.cases[0].old.kgara_commission_amount).toBe('5');
    expect(kept.cases[0].defaulted).toEqual([]);
    expect(() =>
      parseBackfillRecord({
        version: 2,
        cases: [
          {
            ...withoutCommission(ID_A),
            after: row(CASE_QUOTE_COLUMNS, ID_A),
          },
        ],
        lines: [],
      }),
    ).toThrow('kgara_commission_amount');
  });

  it('file bản hiện hành thiếu cột thì từ chối', () => {
    expect(() =>
      parseBackfillRecord({
        version: 3,
        cases: [withoutCommission(ID_A)],
        lines: [],
      }),
    ).toThrow('kgara_commission_amount');
  });

  it('đọc file cũ: không có tên DB và giá trị sau khi ghi', () => {
    const parsed = parseBackfillRecord({
      cases: [{ ...row(CASE_QUOTE_COLUMNS, ID_A), case_code: 'GR-1' }],
      lines: [row(LINE_QUOTE_COLUMNS, ID_B)],
    });

    expect(parsed.database).toBeNull();
    expect(parsed.cases[0].after).toBeNull();
    expect(parsed.lines).toHaveLength(1);
  });

  it.each([
    ['không phải object', []],
    ['thiếu mảng lines', { cases: [] }],
    ['id không phải UUID', { cases: [{ id: 'x' }], lines: [] }],
    ['thiếu cột', { cases: [{ id: ID_A, source_snapshot: {} }], lines: [] }],
    [
      'có cột lạ',
      {
        cases: [row(CASE_QUOTE_COLUMNS, ID_A, { updated_at: 'x' })],
        lines: [],
      },
    ],
  ])('từ chối file %s', (_name, input) => {
    expect(() => parseBackfillRecord(input)).toThrow();
  });
});

describe('buildRestoreSql', () => {
  it('chỉ ghi cột của backfill và source_snapshot, không đụng updated_at', () => {
    const sql = buildRestoreSql('cases_garage', CASE_QUOTE_COLUMNS);

    expect(sql.update).toContain('outstanding_amount = r.outstanding_amount');
    expect(sql.update).toContain('source_snapshot = r.source_snapshot');
    expect(sql.update).toContain(
      'jsonb_populate_record(NULL::cases_garage, $2::jsonb)',
    );
    expect(sql.update).not.toContain('updated_at');
    expect(sql.matches).toContain('IS NOT DISTINCT FROM');
    // Dry-run chạy trong transaction chỉ đọc nên không được khóa dòng.
    expect(sql.matches).not.toContain('FOR UPDATE');
  });
});

describe('buildUnchangedColumnsSql', () => {
  it('chỉ so các cột được điền mặc định, ép kiểu theo cột', () => {
    const sql = buildUnchangedColumnsSql('cases_garage', [
      'kgara_commission_amount',
    ]);

    expect(sql).toContain(
      'ROW(t.kgara_commission_amount) IS NOT DISTINCT FROM ROW(r.kgara_commission_amount)',
    );
    expect(sql).toContain('jsonb_populate_record(NULL::cases_garage');
  });
});

describe('classifyRestoreRow', () => {
  it.each([
    [
      {
        exists: true,
        matchesOld: false,
        matchesAfter: null,
        changedLater: true,
      },
      'CONFLICT',
    ],
    [{ exists: false, matchesOld: false, matchesAfter: false }, 'MISSING'],
    [{ exists: true, matchesOld: true, matchesAfter: false }, 'RESTORED'],
    [{ exists: true, matchesOld: false, matchesAfter: true }, 'SAFE'],
    [{ exists: true, matchesOld: false, matchesAfter: false }, 'CONFLICT'],
    [{ exists: true, matchesOld: false, matchesAfter: null }, 'UNVERIFIED'],
  ])('%j → %s', (input, expected) => {
    expect(classifyRestoreRow(input)).toBe(expected);
  });
});

describe('planRestoreGate', () => {
  const base = {
    recordDatabase: 'erp_demo' as string | null,
    currentDatabase: 'erp_demo',
    skipConflicts: false,
    allowUnverified: false,
    counts: { SAFE: 3, RESTORED: 0, CONFLICT: 0, MISSING: 0, UNVERIFIED: 0 },
  };

  it('cho ghi khi mọi dòng an toàn', () => {
    expect(planRestoreGate(base)).toEqual([]);
  });

  it('chặn khi file thuộc DB khác, kể cả khi đã cho phép bỏ qua', () => {
    const errors = planRestoreGate({
      ...base,
      currentDatabase: 'other',
      skipConflicts: true,
      allowUnverified: true,
    });

    expect(errors.join()).toContain('erp_demo');
  });

  it('chặn dòng đã bị sửa hoặc mất, trừ khi --skip-conflicts', () => {
    const counts = { ...base.counts, CONFLICT: 1, MISSING: 1 };

    expect(planRestoreGate({ ...base, counts })).toHaveLength(1);
    expect(planRestoreGate({ ...base, counts, skipConflicts: true })).toEqual(
      [],
    );
  });

  it('file cũ không kiểm được: cần --allow-unverified', () => {
    const input = {
      ...base,
      recordDatabase: null,
      counts: { ...base.counts, SAFE: 0, UNVERIFIED: 3 },
    };

    expect(planRestoreGate(input)).toHaveLength(1);
    expect(planRestoreGate({ ...input, allowUnverified: true })).toEqual([]);
  });
});
