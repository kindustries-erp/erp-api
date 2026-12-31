import type { ReconciliationGarageChange } from './reconciliation-garage-changes.helper';
import {
  compactDraft,
  draftToWorkRows,
  rebaseDraft,
  removeApplied,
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
