/**
 * Sao kê cấn với hóa đơn CỦA CHÍNH khoản nợ (hàm thuần). Sổ cấn trừ chỉ biết cặp (dòng tiền, hóa đơn), không
 * biết khoản nợ, nên phần của từng khoản suy từ hai phía: tiền phiếu thu chi trả cho khoản và hóa đơn cấn vào khoản.
 */

/** Tiền một phiếu thu chi trả cho một khoản nợ, kèm dòng sao kê phiếu đang gắn. */
export interface DebtCash {
  debtId: string;
  voucherId: string;
  lineId: string | null;
  /** Ngày dòng tiền, để dùng dòng cũ trước. */
  date: string | null;
  amount: number;
}

/** Hóa đơn cấn vào một khoản nợ. */
export interface DebtInvoice {
  debtId: string;
  invoiceId: string;
  date: string | null;
  amount: number;
}

/** Dòng cấn sao kê với hóa đơn còn hiệu lực trong sổ, cũ trước. */
export interface NettingRow {
  id: string;
  lineId: string;
  invoiceId: string;
  amount: number;
}

export interface NettingPair {
  lineId: string;
  invoiceId: string;
  amount: number;
}

export interface NettingState {
  cash: DebtCash[];
  invoices: DebtInvoice[];
  rows: NettingRow[];
}

/** Phần chưa cấn của dòng tiền và hóa đơn. */
export interface NettingRoom {
  lineLeft: Map<string, number>;
  invoiceLeft: Map<string, number>;
}

const cents = (value: number) => Math.round(value * 100);
const keyOf = (lineId: string, invoiceId: string) => `${lineId}|${invoiceId}`;
const byAge = (
  a: { date: string | null; id: string },
  b: { date: string | null; id: string },
) =>
  (a.date ?? '9999').localeCompare(b.date ?? '9999') ||
  a.id.localeCompare(b.id);

interface Bucket {
  id: string;
  date: string | null;
  left: number;
}

function bucketsOf(
  rows: { id: string; date: string | null; amount: number }[],
): Bucket[] {
  const out = new Map<string, Bucket>();
  for (const { id, date, amount } of rows) {
    const hit = out.get(id);
    if (hit) hit.left += cents(amount);
    else out.set(id, { id, date, left: cents(amount) });
  }
  return [...out.values()].sort(byAge);
}

const linesOf = (state: NettingState, debtId: string) =>
  bucketsOf(
    state.cash.flatMap((c) =>
      c.debtId === debtId && c.lineId
        ? [{ id: c.lineId, date: c.date, amount: c.amount }]
        : [],
    ),
  );
const invoicesOf = (state: NettingState, debtId: string) =>
  bucketsOf(
    state.invoices
      .filter((i) => i.debtId === debtId)
      .map((i) => ({ id: i.invoiceId, date: i.date, amount: i.amount })),
  );

/** Rót tiền của từng dòng vào các hóa đơn, cũ trước; trả số xu theo cặp. */
function pour(
  lines: Bucket[],
  invoices: Bucket[],
  limit: (lineId: string, invoiceId: string) => number = () => Infinity,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const line of lines) {
    for (const invoice of invoices) {
      const amount = Math.min(
        line.left,
        invoice.left,
        limit(line.id, invoice.id),
      );
      if (amount <= 0) continue;
      out.set(keyOf(line.id, invoice.id), amount);
      line.left -= amount;
      invoice.left -= amount;
    }
  }
  return out;
}

/** Số đã cấn theo cặp, trừ phần các khoản KHÁC cần trên cùng cặp đó. */
function ownNetting(state: NettingState, debtId: string): Map<string, number> {
  const own = new Map<string, number>();
  for (const row of state.rows) {
    const key = keyOf(row.lineId, row.invoiceId);
    own.set(key, (own.get(key) ?? 0) + cents(row.amount));
  }
  const others = new Set(
    [...state.cash, ...state.invoices]
      .map((r) => r.debtId)
      .filter((id) => id !== debtId),
  );
  for (const other of others) {
    const needs = pour(linesOf(state, other), invoicesOf(state, other));
    needs.forEach((amount, key) => {
      if (own.has(key)) own.set(key, Math.max(0, own.get(key)! - amount));
    });
  }
  return own;
}

/**
 * Phần sao kê còn phải cấn với hóa đơn của khoản, tối đa bằng tiền phiếu thu chi trả cho khoản, bằng số hóa đơn
 * cấn vào khoản, và không vượt phần còn lại của dòng tiền (`lineLeft`) hay hóa đơn (`invoiceLeft`).
 */
export function planNetting(
  state: NettingState,
  debtId: string,
  room: NettingRoom,
): NettingPair[] {
  const lines = linesOf(state, debtId);
  const invoices = invoicesOf(state, debtId);
  const own = ownNetting(state, debtId);
  // Phần đã cấn rồi thì lấy ra trước, mới rót phần còn thiếu.
  pour(lines, invoices, (l, i) => own.get(keyOf(l, i)) ?? 0);
  for (const bucket of lines) {
    bucket.left = Math.min(
      bucket.left,
      cents(room.lineLeft.get(bucket.id) ?? 0),
    );
  }
  for (const bucket of invoices) {
    bucket.left = Math.min(
      bucket.left,
      cents(room.invoiceLeft.get(bucket.id) ?? 0),
    );
  }
  return toPairs(pour(lines, invoices));
}

const toPairs = (pairs: Map<string, number>): NettingPair[] =>
  [...pairs].flatMap(([key, amount]) => {
    if (amount <= 0) return [];
    const [lineId, invoiceId] = key.split('|');
    return [{ lineId, invoiceId, amount: amount / 100 }];
  });

/** Phần cấn thêm của từng khoản, lần lượt: khoản sau chỉ dùng phần dòng tiền, hóa đơn mà khoản trước để lại. */
export function planNettingByDebt(
  state: NettingState,
  debtIds: string[],
  room: NettingRoom,
): Map<string, NettingPair[]> {
  const rows = [...state.rows];
  const left = {
    lineLeft: new Map(room.lineLeft),
    invoiceLeft: new Map(room.invoiceLeft),
  };
  const out = new Map<string, NettingPair[]>();
  for (const debtId of debtIds) {
    const pairs = planNetting({ ...state, rows }, debtId, left);
    if (pairs.length) out.set(debtId, pairs);
    for (const pair of pairs) {
      rows.push({ id: '', ...pair });
      grow(left.lineLeft, pair.lineId, -pair.amount);
      grow(left.invoiceLeft, pair.invoiceId, -pair.amount);
    }
  }
  return out;
}

/** Chỉ đổi dòng đang có trong bảng: dòng tiền đã xóa, hóa đơn đã hủy không được mở lại chỗ trống. */
function grow(left: Map<string, number>, id: string, amount: number): void {
  const now = left.get(id);
  if (now !== undefined) left.set(id, (cents(now) + cents(amount)) / 100);
}

/** Khoản nào có tiền, dòng sao kê hoặc hóa đơn khác đi giữa hai lần đọc. */
export function touchedDebts(
  before: NettingState,
  after: NettingState,
  debtIds: string[],
): string[] {
  const sign = (state: NettingState, debtId: string) =>
    [
      ...state.cash
        .filter((c) => c.debtId === debtId)
        .map((c) => `${c.voucherId}|${c.lineId ?? ''}|${cents(c.amount)}`),
      ...invoicesOf(state, debtId).map((i) => `${i.id}|${i.left}`),
    ]
      .sort()
      .join();
  return debtIds.filter((id) => sign(before, id) !== sign(after, id));
}

export interface ResyncPlan {
  /** Phần cấn bị gỡ, theo cặp. */
  removed: NettingPair[];
  /** Phần cấn thêm, theo cặp. */
  added: NettingPair[];
  /** Dòng sổ phải đảo. */
  reversalIds: string[];
  /** Phần của người khác nằm chung dòng bị đảo: ghi lại ngay trong cùng lệnh. */
  rewrite: NettingPair[];
}

/**
 * Đưa phần sao kê cấn hóa đơn của các khoản về đúng trạng thái sau lệnh: gỡ phần không còn tiền hoặc hóa đơn
 * tương ứng, rồi cấn phần còn thiếu. Phần của khoản khác và phần kế toán cấn tay giữ nguyên. Hủy phiếu, gỡ sao
 * kê, đổi số tiền, gỡ hóa đơn đều là trường hợp riêng của hàm này.
 */
export function planResync(
  before: NettingState,
  after: NettingState,
  debtIds: string[],
  room: NettingRoom,
): ResyncPlan {
  const rows = [
    ...new Map([...before.rows, ...after.rows].map((r) => [r.id, r])).values(),
  ];
  const removed = excessOf({ ...before, rows }, after, debtIds);
  const freed = {
    lineLeft: new Map(room.lineLeft),
    invoiceLeft: new Map(room.invoiceLeft),
  };
  const undone = toPairs(removed).map((pair) => {
    grow(freed.lineLeft, pair.lineId, pair.amount);
    grow(freed.invoiceLeft, pair.invoiceId, pair.amount);
    return { id: '', ...pair, amount: -pair.amount };
  });
  const added = new Map<string, number>();
  planNettingByDebt(
    { ...after, rows: [...rows, ...undone] },
    debtIds,
    freed,
  ).forEach((pairs) =>
    pairs.forEach((p) => {
      const key = keyOf(p.lineId, p.invoiceId);
      added.set(key, (added.get(key) ?? 0) + cents(p.amount));
    }),
  );
  // Tiền chuyển giữa hai khoản cùng dòng, cùng hóa đơn: số cấn không đổi nên không đảo rồi ghi lại.
  for (const [key, amount] of added) {
    const same = Math.min(amount, removed.get(key) ?? 0);
    if (!same) continue;
    added.set(key, amount - same);
    removed.set(key, removed.get(key)! - same);
  }
  return {
    removed: toPairs(removed),
    added: toPairs(added),
    ...reverseRows(rows, removed),
  };
}

const total = (map: Map<string, number>, part: (key: string) => boolean) =>
  [...map].reduce((sum, [key, amount]) => (part(key) ? sum + amount : sum), 0);

/** Phần đã cấn của từng khoản vượt quá tiền hoặc hóa đơn khoản còn giữ sau lệnh, tính bằng xu. */
function excessOf(
  before: NettingState,
  after: NettingState,
  debtIds: string[],
): Map<string, number> {
  const removed = new Map<string, number>();
  const left = (buckets: Bucket[], id: string) =>
    buckets.find((b) => b.id === id)?.left ?? 0;
  for (const debtId of debtIds) {
    const own = ownNetting(before, debtId);
    const mine = pour(
      linesOf(before, debtId),
      invoicesOf(before, debtId),
      (l, i) => own.get(keyOf(l, i)) ?? 0,
    );
    const drop = (part: (key: string) => boolean, keep: number) => {
      let excess = total(mine, part) - keep;
      for (const [key, amount] of mine) {
        if (!part(key) || excess <= 0) continue;
        const cut = Math.min(amount, excess);
        mine.set(key, amount - cut);
        removed.set(key, (removed.get(key) ?? 0) + cut);
        excess -= cut;
      }
    };
    for (const line of linesOf(before, debtId)) {
      drop(
        (key) => key.startsWith(`${line.id}|`),
        left(linesOf(after, debtId), line.id),
      );
    }
    for (const invoice of invoicesOf(before, debtId)) {
      drop(
        (key) => key.endsWith(`|${invoice.id}`),
        left(invoicesOf(after, debtId), invoice.id),
      );
    }
  }
  return removed;
}

/** Chọn dòng sổ phải đảo cho từng cặp, mới nhất trước; phần thừa của dòng đảo thì ghi lại. */
function reverseRows(
  rows: NettingRow[],
  removed: Map<string, number>,
): Pick<ResyncPlan, 'reversalIds' | 'rewrite'> {
  const reversalIds: string[] = [];
  const rewrite = new Map<string, number>();
  removed.forEach((amount, key) => {
    if (amount <= 0) return;
    let left = amount;
    for (const row of [...rows].reverse()) {
      if (left <= 0) break;
      if (keyOf(row.lineId, row.invoiceId) !== key) continue;
      reversalIds.push(row.id);
      left -= cents(row.amount);
    }
    if (left < 0) rewrite.set(key, -left);
  });
  return { reversalIds, rewrite: toPairs(rewrite) };
}
