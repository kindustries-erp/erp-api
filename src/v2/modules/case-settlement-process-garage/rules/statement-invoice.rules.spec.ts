import {
  type NettingState,
  planNetting,
  planResync,
  touchedDebts,
} from './statement-invoice.rules';

const cash = (
  debtId: string,
  voucherId: string,
  lineId: string | null,
  amount: number,
  date = '2026-07-01',
) => ({ debtId, voucherId, lineId, amount, date });
const inv = (
  debtId: string,
  invoiceId: string,
  amount: number,
  date = '2026-07-01',
) => ({ debtId, invoiceId, amount, date });
const row = (
  id: string,
  lineId: string,
  invoiceId: string,
  amount: number,
) => ({ id, lineId, invoiceId, amount });
const state = (over: Partial<NettingState>): NettingState => ({
  cash: [],
  invoices: [],
  rows: [],
  ...over,
});
const room = (
  lines: Record<string, number>,
  invoices: Record<string, number>,
) => ({
  lineLeft: new Map(Object.entries(lines)),
  invoiceLeft: new Map(Object.entries(invoices)),
});

describe('planNetting', () => {
  it('sao kê cấn hóa đơn của khoản, hóa đơn cũ trước, tối đa bằng tiền phiếu thu', () => {
    const s = state({
      cash: [cash('K', 'v1', 'L1', 700)],
      invoices: [
        inv('K', 'I2', 500, '2026-07-09'),
        inv('K', 'I1', 400, '2026-07-02'),
      ],
    });
    expect(
      planNetting(s, 'K', room({ L1: 900 }, { I1: 400, I2: 500 })),
    ).toEqual([
      { lineId: 'L1', invoiceId: 'I1', amount: 400 },
      { lineId: 'L1', invoiceId: 'I2', amount: 300 },
    ]);
  });

  it('đã cấn đủ thì không cấn thêm; cấn một phần thì chỉ bù phần thiếu', () => {
    const base = {
      cash: [cash('K', 'v1', 'L1', 700)],
      invoices: [inv('K', 'I1', 700)],
    };
    const full = state({ ...base, rows: [row('n1', 'L1', 'I1', 700)] });
    expect(planNetting(full, 'K', room({ L1: 0 }, { I1: 0 }))).toEqual([]);
    const half = state({ ...base, rows: [row('n1', 'L1', 'I1', 300)] });
    expect(planNetting(half, 'K', room({ L1: 400 }, { I1: 400 }))).toEqual([
      { lineId: 'L1', invoiceId: 'I1', amount: 400 },
    ]);
  });

  it('cặp dùng chung: phần khoản khác đã cấn không tính cho khoản này', () => {
    const s = state({
      cash: [cash('K', 'v1', 'L1', 300), cash('B', 'v2', 'L1', 600)],
      invoices: [inv('K', 'I1', 300), inv('B', 'I1', 600)],
      rows: [row('n1', 'L1', 'I1', 600)],
    });
    expect(planNetting(s, 'K', room({ L1: 300 }, { I1: 300 }))).toEqual([
      { lineId: 'L1', invoiceId: 'I1', amount: 300 },
    ]);
  });

  it('không vượt phần còn lại của dòng tiền và hóa đơn; tiền mặt bỏ qua', () => {
    const s = state({
      cash: [cash('K', 'v1', 'L1', 700), cash('K', 'v2', null, 100)],
      invoices: [inv('K', 'I1', 800)],
    });
    expect(planNetting(s, 'K', room({ L1: 500 }, { I1: 200 }))).toEqual([
      { lineId: 'L1', invoiceId: 'I1', amount: 200 },
    ]);
    expect(planNetting(s, 'K', room({ L1: 0 }, { I1: 800 }))).toEqual([]);
  });
});

/** Gỡ phiếu hoặc hóa đơn, không còn chỗ trống để cấn thêm. */
function planRelease(
  before: NettingState,
  gone: {
    voucherId?: string;
    invoices?: { debtId: string; invoiceId: string }[];
  },
) {
  const after = {
    ...before,
    cash: before.cash.filter((c) => c.voucherId !== gone.voucherId),
    invoices: before.invoices.filter(
      (i) =>
        !gone.invoices?.some(
          (g) => g.debtId === i.debtId && g.invoiceId === i.invoiceId,
        ),
    ),
  };
  const { added, ...plan } = planResync(
    before,
    after,
    touchedDebts(before, after, ['K', 'B']),
    room({}, {}),
  );
  expect(added).toEqual([]);
  return plan;
}

describe('planResync: chỉ gỡ', () => {
  const single = state({
    cash: [cash('K', 'v1', 'L1', 700)],
    invoices: [inv('K', 'I1', 700)],
    rows: [row('n1', 'L1', 'I1', 700)],
  });

  it('gỡ sao kê hoặc hóa đơn đều gỡ hết phần cấn của khoản', () => {
    const expected = {
      removed: [{ lineId: 'L1', invoiceId: 'I1', amount: 700 }],
      reversalIds: ['n1'],
      rewrite: [],
    };
    expect(planRelease(single, { voucherId: 'v1' })).toEqual(expected);
    expect(
      planRelease(single, { invoices: [{ debtId: 'K', invoiceId: 'I1' }] }),
    ).toEqual(expected);
  });

  it('dòng cấn dùng chung: đảo cả dòng rồi ghi lại phần của khoản khác', () => {
    const s = state({
      cash: [cash('K', 'v1', 'L1', 300), cash('B', 'v2', 'L1', 600)],
      invoices: [inv('K', 'I1', 300), inv('B', 'I1', 600)],
      rows: [row('n1', 'L1', 'I1', 900)],
    });
    expect(planRelease(s, { voucherId: 'v1' })).toEqual({
      removed: [{ lineId: 'L1', invoiceId: 'I1', amount: 300 }],
      reversalIds: ['n1'],
      rewrite: [{ lineId: 'L1', invoiceId: 'I1', amount: 600 }],
    });
  });

  it('phiếu trả nhiều khoản: gỡ phần cấn của mọi khoản phiếu đang trả', () => {
    const s = state({
      cash: [cash('K', 'v1', 'L1', 300), cash('B', 'v1', 'L1', 600)],
      invoices: [inv('K', 'I1', 300), inv('B', 'I2', 600)],
      rows: [row('n1', 'L1', 'I1', 300), row('n2', 'L1', 'I2', 600)],
    });
    expect(planRelease(s, { voucherId: 'v1' }).reversalIds.sort()).toEqual([
      'n1',
      'n2',
    ]);
  });

  it('hai phiếu cùng dòng tiền: gỡ một phiếu giữ phần của phiếu kia', () => {
    const s = state({
      cash: [cash('K', 'v1', 'L1', 300), cash('K', 'v2', 'L1', 400)],
      invoices: [inv('K', 'I1', 700)],
      rows: [row('n1', 'L1', 'I1', 700)],
    });
    expect(planRelease(s, { voucherId: 'v1' })).toEqual({
      removed: [{ lineId: 'L1', invoiceId: 'I1', amount: 300 }],
      reversalIds: ['n1'],
      rewrite: [{ lineId: 'L1', invoiceId: 'I1', amount: 400 }],
    });
  });

  it('phần cấn thừa làm tay ở trang Sao kê không bị gỡ theo', () => {
    const s = { ...single, rows: [row('n1', 'L1', 'I1', 1000)] };
    expect(planRelease(s, { voucherId: 'v1' })).toEqual({
      removed: [{ lineId: 'L1', invoiceId: 'I1', amount: 700 }],
      reversalIds: ['n1'],
      rewrite: [{ lineId: 'L1', invoiceId: 'I1', amount: 300 }],
    });
  });

  it('chưa cấn gì thì không có dòng nào để đảo', () => {
    expect(planRelease({ ...single, rows: [] }, { voucherId: 'v1' })).toEqual({
      removed: [],
      reversalIds: [],
      rewrite: [],
    });
  });
});

describe('planResync: gỡ và cấn lại', () => {
  const before = state({
    cash: [cash('K', 'v1', 'L1', 700)],
    invoices: [inv('K', 'I1', 700)],
    rows: [row('n1', 'L1', 'I1', 700)],
  });

  it('đổi sang dòng sao kê khác: gỡ dòng cũ, cấn dòng mới', () => {
    const after = { ...before, cash: [cash('K', 'v1', 'L2', 700)] };
    expect(
      planResync(before, after, ['K'], room({ L1: 0, L2: 700 }, { I1: 0 })),
    ).toEqual({
      removed: [{ lineId: 'L1', invoiceId: 'I1', amount: 700 }],
      added: [{ lineId: 'L2', invoiceId: 'I1', amount: 700 }],
      reversalIds: ['n1'],
      rewrite: [],
    });
  });

  it('giảm số tiền: chỉ gỡ phần thừa; tăng lại: chỉ cấn phần thiếu', () => {
    const less = { ...before, cash: [cash('K', 'v1', 'L1', 500)] };
    expect(planResync(before, less, ['K'], room({ L1: 0 }, { I1: 0 }))).toEqual(
      {
        removed: [{ lineId: 'L1', invoiceId: 'I1', amount: 200 }],
        added: [],
        reversalIds: ['n1'],
        rewrite: [{ lineId: 'L1', invoiceId: 'I1', amount: 500 }],
      },
    );
    const small = { ...less, rows: [row('n2', 'L1', 'I1', 500)] };
    expect(
      planResync(
        small,
        { ...before, rows: small.rows },
        ['K'],
        room({ L1: 200 }, { I1: 200 }),
      ),
    ).toEqual({
      removed: [],
      added: [{ lineId: 'L1', invoiceId: 'I1', amount: 200 }],
      reversalIds: [],
      rewrite: [],
    });
  });

  it('phiếu mới trả hai khoản: mỗi khoản cấn hóa đơn của mình, không dùng chung một phần tiền', () => {
    const after = state({
      cash: [cash('K', 'v1', 'L1', 300), cash('B', 'v1', 'L1', 600)],
      invoices: [inv('K', 'I1', 300), inv('B', 'I2', 600)],
    });
    expect(
      planResync(
        { ...after, cash: [] },
        after,
        ['K', 'B'],
        room({ L1: 700 }, { I1: 300, I2: 600 }),
      ).added,
    ).toEqual([
      { lineId: 'L1', invoiceId: 'I1', amount: 300 },
      { lineId: 'L1', invoiceId: 'I2', amount: 400 },
    ]);
  });

  it('tiền chuyển giữa hai khoản chung dòng, chung hóa đơn: sổ cấn không đổi', () => {
    const invoices = [inv('K', 'I1', 700), inv('B', 'I1', 700)];
    const from = { ...before, invoices };
    const to = { ...from, cash: [cash('B', 'v1', 'L1', 700)] };
    expect(
      planResync(from, to, ['K', 'B'], room({ L1: 0 }, { I1: 0 })),
    ).toEqual({ removed: [], added: [], reversalIds: [], rewrite: [] });
  });

  it('hóa đơn đã hủy không được cấn lại vào phần vừa gỡ', () => {
    const after = { ...before, cash: [cash('K', 'v1', 'L2', 700)] };
    expect(
      planResync(before, after, ['K'], room({ L1: 0, L2: 700 }, {})).added,
    ).toEqual([]);
  });

  it('chỉ khoản có tiền, sao kê hoặc hóa đơn khác đi mới bị tính lại', () => {
    const two = state({
      cash: [cash('K', 'v1', 'L1', 300), cash('B', 'v2', null, 600)],
    });
    const linked = {
      ...two,
      cash: [two.cash[0], cash('B', 'v2', 'L2', 600)],
    };
    expect(touchedDebts(two, linked, ['K', 'B'])).toEqual(['B']);
    expect(touchedDebts(two, two, ['K', 'B'])).toEqual([]);
  });
});
