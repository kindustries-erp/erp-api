import type { ReconciliationGarageChange } from './reconciliation-garage-changes.helper';
import {
  compactDraft,
  draftToWorkRows,
  rebaseDraft,
  removeApplied,
  WEB_CLEAR,
  WEB_MEMO_MAX,
  webRowIds,
  type WebDraftCells,
  type WebDraftRow,
} from './reconciliation-garage-web-draft.rules';
import type {
  WorkSnapshot,
  WorkSnapshotRow,
} from './reconciliation-garage-work.types';

const row = (over: Partial<WorkSnapshotRow>): WorkSnapshotRow => ({
  key: 1,
  caseId: 'c1',
  caseCode: 'PDV-1',
  category: 'CUSTOMER',
  party: 'Khách A',
  amount: 100,
  debtId: 'd1',
  voucherId: null,
  voucherCode: null,
  statementCode: null,
  invoiceId: null,
  invoiceCode: null,
  note: '',
  ...over,
});
const work = (...rows: Partial<WorkSnapshotRow>[]): WorkSnapshot => ({
  rows: rows.map((r, i) => row({ ...r, key: i + 1 })),
  debts: [],
  caseCodes: { 'PDV-1': 'c1' },
  access: { invoices: true, bank: true, cash: true },
});
const draftOf = (
  id: string,
  cells: WebDraftCells,
  over: Partial<WebDraftRow> = {},
): WebDraftRow => ({
  id,
  caseCode: 'PDV-1',
  category: 'Thu khách hàng',
  party: 'Khách A',
  cells,
  ...over,
});
const NEW = { newDate: '2026-12-20', newAmount: 50, newMethod: 'Tiền mặt' };
const V1 = { voucherId: 'v1', voucherCode: 'PT-1' };

describe('nháp đối soát trên web', () => {
  it('khóa hàng không đổi khi thứ tự đổi, hàng giống hệt nhau vẫn khác khóa', () => {
    const a = webRowIds(work({}, V1).rows);
    const b = webRowIds(work(V1, {}).rows);
    expect(new Set(a)).toEqual(new Set(b));
    expect(new Set(webRowIds(work({}, {}).rows)).size).toBe(2);
  });

  it('bỏ ô trống và hàng hết ô, giữ hàng vừa thêm', () => {
    expect(
      compactDraft([
        draftOf('a', { note: ' ' }),
        draftOf('b', { newAmount: 5, note: '' }),
        draftOf('new:1', {}),
      ]),
    ).toEqual([draftOf('b', { newAmount: 5 }), draftOf('new:1', {})]);
  });

  it('thành hàng như file: giữ ô cũ, chồng ô điền; hàng thêm đánh số tiếp và không có khóa dòng', () => {
    const snap = work({}, { ...V1, amount: null });
    const [, second] = webRowIds(snap.rows);
    const out = draftToWorkRows(snap, [
      draftOf('new:1', { invoiceCode: 'HD-9' }),
      draftOf('new:trống', {}),
      draftOf(second, { statementCode: 'NH-1' }),
    ]);
    expect(out.rows).toEqual([
      {
        rowNumber: 2,
        cells: {
          caseCode: 'PDV-1',
          category: 'Thu khách hàng',
          party: 'Khách A',
          rowKey: 2,
          voucherCode: 'PT-1',
          statementCode: 'NH-1',
        },
      },
      {
        rowNumber: 3,
        cells: {
          caseCode: 'PDV-1',
          category: 'Thu khách hàng',
          party: 'Khách A',
          invoiceCode: 'HD-9',
        },
      },
    ]);
    expect(out.draftKeys).toEqual({ 2: second, 3: 'new:1' });
  });
});

describe('làm mới số liệu giữ ô đã điền', () => {
  const [blank] = webRowIds(work({}).rows);
  const rebase = (snap: WorkSnapshot, draft: WebDraftRow[]) =>
    rebaseDraft(snap, draft, () => 'x');

  it('hàng còn chỗ: giữ nguyên', () => {
    const draft = [draftOf(blank, NEW)];
    expect(rebase(work({}), draft)).toEqual({ draft, moved: [] });
  });

  it('khoản đã có phiếu mới: chuyển sang hàng trống cùng khoản, không có thì thành hàng thêm và báo', () => {
    const roomy = work(V1, { invoiceId: 'i1', invoiceCode: 'HD-1' });
    expect(rebase(roomy, [draftOf(blank, NEW)])).toEqual({
      draft: [draftOf(webRowIds(roomy.rows)[1], NEW)],
      moved: [],
    });
    expect(rebase(work(V1), [draftOf(blank, NEW)])).toEqual({
      draft: [draftOf('new:x', NEW)],
      moved: ['new:x'],
    });
  });

  it('không tự chuyển sao kê sang phiếu thu chi khác', () => {
    const [withVoucher] = webRowIds(work(V1).rows);
    const out = rebase(work({ voucherId: 'v2', voucherCode: 'PT-2' }), [
      draftOf(withVoucher, { statementCode: 'NH-1' }),
    ]);
    expect(out.moved).toEqual(['new:x']);
  });

  it('chứng từ hệ thống đã ghi đúng như nháp thì bỏ khỏi nháp', () => {
    expect(
      rebase(work({ invoiceId: 'i1', invoiceCode: 'HD-1' }), [
        draftOf(blank, { invoiceCode: 'hd-1' }),
      ]),
    ).toEqual({ draft: [], moved: [] });
  });

  it('hai hàng nháp không dồn vào cùng một hàng', () => {
    const [a, b] = webRowIds(work({}, {}).rows);
    const out = rebase(work({}), [draftOf(a, NEW), draftOf(b, NEW)]);
    expect(new Set(out.draft.map((d) => d.id)).size).toBe(2);
    expect(out.moved).toHaveLength(1);
  });
});

describe('sau khi ghi', () => {
  const change = (over: Partial<ReconciliationGarageChange>) =>
    ({ rowNumber: 1, ...over }) as ReconciliationGarageChange;

  it('bỏ đúng ô đã ghi, ô chưa ghi còn lại; hàng chỉ còn ghi chú thì bỏ', () => {
    const draft = [
      draftOf('a', { ...NEW, statementCode: 'NH-1', invoiceCode: 'HD-1' }),
      draftOf('b', { statementCode: 'NH-2', note: 'x' }),
      draftOf('c', NEW),
    ];
    expect(
      removeApplied(
        draft,
        [
          change({ kind: 'CREATE' }),
          change({ rowNumber: 2, kind: 'LINK_ADD', target: 'MANAGEMENT' }),
        ],
        { 1: 'a', 2: 'b', 3: 'c' },
      ),
    ).toEqual([draftOf('a', { invoiceCode: 'HD-1' }), draftOf('c', NEW)]);
  });
});

describe('ghi chú riêng', () => {
  const ids = (snap: WorkSnapshot) => webRowIds(snap.rows);
  const rebase = (snap: WorkSnapshot, draft: WebDraftRow[]) =>
    rebaseDraft(snap, draft, () => 'x');
  const [blank] = ids(work({}));

  it('không đi vào hàng kiểm tra; hàng chỉ có ghi chú thì bỏ qua', () => {
    const snap = work({}, {});
    const [a, b] = ids(snap);
    const { rows } = draftToWorkRows(snap, [
      draftOf(a, { ...NEW, memo: 'hỏi lại' }),
      draftOf(b, { memo: 'x' }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].cells).not.toHaveProperty('memo');
  });

  it('còn lại sau khi ghi phiếu, kể cả hàng thêm; ghi chú của phiếu thì bỏ', () => {
    const create = (rowNumber: number) =>
      ({ rowNumber, kind: 'CREATE' }) as ReconciliationGarageChange;
    const out = removeApplied(
      [
        draftOf('a', { ...NEW, note: 'n', memo: 'm1' }),
        draftOf('new:1', { ...NEW, memo: 'm2' }),
      ],
      [create(1), create(2)],
      { 1: 'a', 2: 'new:1' },
    );
    expect(out).toEqual([
      draftOf('a', { memo: 'm1' }),
      draftOf('done:1', { memo: 'm2' }),
    ]);
    const snap = work(V1, { voucherId: 'v2', voucherCode: 'PT-2' });
    expect(rebase(snap, out)).toEqual({
      draft: [
        draftOf(ids(snap)[0], { memo: 'm1' }),
        draftOf(ids(snap)[1], { memo: 'm2' }),
      ],
      moved: [],
    });
  });

  it('hết hàng trống thì nối vào hàng cùng khoản, không mất chữ', () => {
    const snap = work(V1);
    const [own] = ids(snap);
    expect(
      rebase(snap, [
        draftOf(blank, { memo: 'sau' }),
        draftOf(own, { memo: 'trước' }),
      ]),
    ).toEqual({ draft: [draftOf(own, { memo: 'trước\nsau' })], moved: [] });
    const long = 'a'.repeat(WEB_MEMO_MAX);
    expect(
      rebase(snap, [
        draftOf(blank, { memo: 'sau' }),
        draftOf(own, { memo: long }),
      ]).draft,
    ).toEqual([
      draftOf(own, { memo: long }),
      draftOf('new:x', { memo: 'sau' }),
    ]);
  });

  it('khoản không còn thì thành hàng thêm và báo', () => {
    const out = rebase(work({ party: 'Khách B', debtId: 'd2' }), [
      draftOf(blank, { memo: 'giữ' }),
    ]);
    expect(out).toEqual({
      draft: [draftOf('new:x', { memo: 'giữ' })],
      moved: ['new:x'],
    });
  });

  describe('đổi, gỡ chứng từ đã gắn', () => {
    const LINKED = { ...V1, statementCode: 'NH-1' };
    const INVOICED = { ...LINKED, invoiceId: 'i1', invoiceCode: 'HD-1' };
    const change = { statementCode: 'NH-2', statementFrom: 'NH-1' };
    const clear = { invoiceCode: WEB_CLEAR, invoiceFrom: 'HD-1' };
    const rebase = (now: Partial<WorkSnapshotRow>[], id: string, c: object) =>
      rebaseDraft(work(...now), [draftOf(id, c)], () => 'x');

    it('gửi kiểm tra: mã mới hoặc ô trống, không gửi mã cũ', () => {
      const snap = work(INVOICED);
      const [id] = webRowIds(snap.rows);
      const { rows } = draftToWorkRows(snap, [
        draftOf(id, { ...change, ...clear }),
      ]);
      expect(rows[0].cells).toMatchObject({
        statementCode: 'NH-2',
        invoiceCode: '',
      });
      expect(rows[0].cells).not.toHaveProperty('statementFrom');
    });

    it('làm mới: giữ khi mã cũ còn, kể cả khi khóa hàng đổi vì hóa đơn khác', () => {
      const [id] = webRowIds(work(INVOICED).rows);
      expect(rebase([INVOICED], id, change).draft[0].cells).toEqual(change);
      const other = { ...INVOICED, invoiceId: 'i2', invoiceCode: 'HD-2' };
      const moved = rebase([other], id, change);
      expect(moved.moved).toEqual([]);
      expect(moved.draft[0].id).toBe(webRowIds(work(other).rows)[0]);
    });

    it('làm mới: hệ thống đã đổi hoặc gỡ đúng như nháp thì bỏ ô; đổi sang mã khác thì báo lại', () => {
      const [id] = webRowIds(work(INVOICED).rows);
      const done = { ...INVOICED, statementCode: 'NH-2' };
      expect(rebase([done], id, change).draft).toEqual([]);
      expect(rebase([LINKED], id, clear).draft).toEqual([]);
      const taken = rebase(
        [{ ...INVOICED, statementCode: 'NH-9' }],
        id,
        change,
      );
      expect(taken.moved).toEqual(['new:x']);
      expect(taken.draft[0].cells).toEqual({ statementCode: 'NH-2' });
    });

    it('ghi xong bỏ cả mã cũ kèm theo; ô trống thì không giữ mã cũ', () => {
      const left = removeApplied(
        [draftOf('a', { ...change, ...clear })],
        [
          {
            rowNumber: 1,
            kind: 'LINK_CHANGE',
            target: 'MANAGEMENT',
          } as ReconciliationGarageChange,
        ],
        { 1: 'a' },
      );
      expect(left[0].cells).toEqual(clear);
      expect(compactDraft([draftOf('a', { statementFrom: 'NH-1' })])).toEqual(
        [],
      );
    });
  });
});
