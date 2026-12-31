import {
  isReceivableCategory,
  WORK_DEAD_INVOICE_STATES,
  WORK_STOCK_LABELS,
  type WorkCase,
  type WorkCategory,
  type WorkDebt,
  type WorkInvoice,
  type WorkRow,
  type WorkSources,
  type WorkVoucher,
} from './reconciliation-garage-work.types';

const EPSILON = 0.5;
const UNALLOCATED_INVOICE_NOTE = 'Hóa đơn gắn phiếu, chưa cấn theo khoản';

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const COMMISSION_CONTENT = /^(4|5|6(\.\d)?)\.\s*HH/i;

/** Hạng mục của phiếu thu chi theo loại, bên trả và nội dung. */
export function voucherCategory(
  v: Pick<WorkVoucher, 'type' | 'payerType' | 'content'>,
): WorkCategory {
  if (v.type === 'RECEIPT') {
    return v.payerType === 'BH' || v.content.startsWith('3.')
      ? 'INSURER'
      : 'CUSTOMER';
  }
  return COMMISSION_CONTENT.test(v.content) ? 'COMMISSION' : 'SUPPLIER';
}

/** Số tiền được tính của hóa đơn: hủy, bị thay thế, đã ghép điều chỉnh thì bằng 0. */
export const countedInvoiceAmount = (i: WorkInvoice) =>
  WORK_DEAD_INVOICE_STATES.includes(i.state)
    ? 0
    : i.preTax + i.vat + i.adjustment;

export const isStockParty = (party: string) =>
  (WORK_STOCK_LABELS as readonly string[]).includes(party);

interface InvoiceUse {
  invoice: WorkInvoice;
  share: number;
  allocated: boolean;
}

type Bucket<T> = Map<string, T[]>;
function bucket<T>(items: T[], key: (t: T) => string): Bucket<T> {
  const map: Bucket<T> = new Map();
  for (const item of items) {
    const k = key(item);
    const own = map.get(k);
    if (own) own.push(item);
    else map.set(k, [item]);
  }
  return map;
}

const sum = (rows: { share: number }[]) =>
  rows.reduce((total, r) => total + r.share, 0);

/** Khoản chi khớp người bán: theo khóa đối tượng là MST, rồi theo tên. */
function sellerDebt(debts: WorkDebt[], invoice: WorkInvoice) {
  const name = fold(invoice.party);
  return debts.find(
    (d) =>
      (!!invoice.taxCode && d.partyKey === invoice.taxCode) ||
      (!!name && fold(d.party) === name),
  );
}

/**
 * Hóa đơn đã gắn vào phiếu mà chưa cấn theo khoản: hóa đơn vào ưu tiên khoản đúng người bán, còn lại lấp lần lượt
 * các khoản cùng chiều còn thiếu. Mỗi hóa đơn chỉ dùng phần chưa ai dùng (`left`, tính chung cả file).
 */
function placeLinked(
  invoice: WorkInvoice,
  debts: WorkDebt[],
  uses: Map<string, InvoiceUse[]>,
  left: Map<string, number>,
): boolean {
  const same = debts.filter(
    (d) => isReceivableCategory(d.category) === (invoice.direction === 'OUT'),
  );
  const candidates = same.filter((d) => d.category !== 'COMMISSION');
  if (!candidates.length) return false;
  if (
    candidates.some((d) =>
      uses.get(d.id)?.some((u) => u.invoice.id === invoice.id),
    )
  ) {
    return true;
  }
  const seller =
    invoice.direction === 'IN' ? sellerDebt(candidates, invoice) : undefined;
  let placed = false;
  for (const debt of seller ? [seller] : candidates) {
    const room = Math.max(0, left.get(invoice.id) ?? 0);
    const need = debt.amount - sum(uses.get(debt.id) ?? []);
    const share = Math.min(room, Math.max(0, need));
    if (share <= EPSILON) continue;
    uses.set(debt.id, [
      ...(uses.get(debt.id) ?? []),
      { invoice, share, allocated: false },
    ]);
    left.set(invoice.id, room - share);
    placed = true;
  }
  if (!placed) {
    const [first] = seller ? [seller] : candidates;
    uses.set(first.id, [
      ...(uses.get(first.id) ?? []),
      { invoice, share: 0, allocated: false },
    ]);
  }
  return true;
}

/** Phiếu chưa chi hoặc dự thu: hiện ở khoản còn nợ cùng hạng mục để biết là có, tiền tính 0. */
function pendingDebt(v: WorkVoucher, debts: WorkDebt[]) {
  const category = voucherCategory(v);
  const open = debts.filter(
    (d) => d.category === category && d.outstanding > EPSILON,
  );
  const party = fold(v.party);
  return (
    open.find((d) => !!party && fold(d.party) === party) ??
    (open.length === 1 ? open[0] : undefined)
  );
}

const blank = (
  c: WorkCase,
  category: WorkCategory,
  party: string,
): WorkRow => ({
  caseId: c.id,
  caseCode: c.code,
  category,
  party,
  amount: null,
  debtId: null,
  voucherId: null,
  voucherCode: null,
  voucherShare: null,
  statementCode: null,
  invoiceId: null,
  invoiceCode: null,
  invoiceShare: null,
  note: '',
});

const formatMoney = (n: number) =>
  Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');

function noDebtNote(c: WorkCase): string {
  if (c.status === 'CANCELLED') return 'Phiếu đã hủy';
  return `Chưa ghi công nợ. Tổng tiền trên phiếu: ${formatMoney(c.total)}`;
}

/** Các hàng của một khoản: đủ hàng cho số phiếu thu chi hoặc số hóa đơn nhiều hơn. */
function debtRows(
  c: WorkCase,
  debt: WorkDebt,
  cash: { voucher: WorkVoucher; share: number }[],
  invoices: InvoiceUse[],
): WorkRow[] {
  const count = Math.max(1, cash.length, invoices.length);
  let need = debt.amount;
  return Array.from({ length: count }, (_, i) => {
    const row = blank(c, debt.category, debt.party);
    row.debtId = debt.id;
    if (i === 0) row.amount = debt.amount;
    const paid = cash[i];
    if (paid) {
      row.voucherId = paid.voucher.id;
      row.voucherCode = paid.voucher.code;
      row.statementCode = paid.voucher.statementCode;
      if (
        paid.voucher.status === 'PAID' &&
        Math.abs(paid.share - paid.voucher.amount) > EPSILON
      ) {
        row.voucherShare = paid.share;
      }
    }
    const used = invoices[i];
    if (used) {
      row.invoiceId = used.invoice.id;
      row.invoiceCode = used.invoice.code;
      const natural = Math.max(
        0,
        Math.min(need, countedInvoiceAmount(used.invoice)),
      );
      if (Math.abs(natural - used.share) > EPSILON) {
        row.invoiceShare = used.share;
      }
      need -= Math.min(natural, used.share);
      if (!used.allocated) row.note = UNALLOCATED_INVOICE_NOTE;
    }
    return row;
  });
}

/**
 * Chia từng phiếu dịch vụ thành hàng theo hạng mục (khoản công nợ). Mỗi hàng một phiếu thu chi, một sao kê, một
 * hóa đơn. Phiếu chưa ghi công nợ vẫn có một hàng, không có số phải thu.
 */
export function buildWorkRows(
  cases: WorkCase[],
  sources: WorkSources,
): WorkRow[] {
  const debtsOf = bucket(sources.debts, (d) => d.caseId);
  const cashOf = bucket(sources.cash, (s) => s.debtId);
  const sharesOf = bucket(sources.invoiceShares, (s) => s.debtId);
  const linksOf = bucket(sources.invoiceLinks, (l) => l.caseId);
  const vouchers = new Map(sources.vouchers.map((v) => [v.id, v]));
  const invoices = new Map(sources.invoices.map((i) => [i.id, i]));
  const allocated = new Set(sources.cash.map((s) => s.voucherId));
  const pendingOf: Bucket<WorkVoucher> = new Map();
  for (const v of sources.vouchers) {
    if (v.status === 'PAID' || allocated.has(v.id)) continue;
    for (const id of v.caseIds) {
      pendingOf.set(id, [...(pendingOf.get(id) ?? []), v]);
    }
  }
  const left = new Map(
    sources.invoices.map((i) => [i.id, countedInvoiceAmount(i)]),
  );
  for (const s of sources.invoiceShares) {
    left.set(s.invoiceId, (left.get(s.invoiceId) ?? 0) - s.amount);
  }

  return cases.flatMap((c) => {
    const debts = debtsOf.get(c.id) ?? [];
    const uses = new Map<string, InvoiceUse[]>(
      debts.map((d) => [
        d.id,
        (sharesOf.get(d.id) ?? []).flatMap((s) => {
          const invoice = invoices.get(s.invoiceId);
          return invoice ? [{ invoice, share: s.amount, allocated: true }] : [];
        }),
      ]),
    );
    const orphans: WorkInvoice[] = [];
    for (const { invoiceId } of linksOf.get(c.id) ?? []) {
      const invoice = invoices.get(invoiceId);
      if (invoice && !placeLinked(invoice, debts, uses, left)) {
        orphans.push(invoice);
      }
    }
    const pending = bucket(
      (pendingOf.get(c.id) ?? []).flatMap((voucher) => {
        const debt = pendingDebt(voucher, debts);
        return debt ? [{ debtId: debt.id, voucher }] : [];
      }),
      (p) => p.debtId,
    );
    const rows = debts.flatMap((debt) => {
      const cash = (cashOf.get(debt.id) ?? [])
        .flatMap((s) => {
          const voucher = vouchers.get(s.voucherId);
          return voucher ? [{ voucher, share: s.amount }] : [];
        })
        .sort((a, b) =>
          `${a.voucher.date}${a.voucher.code}`.localeCompare(
            `${b.voucher.date}${b.voucher.code}`,
          ),
        );
      const waiting = (pending.get(debt.id) ?? []).map(({ voucher }) => ({
        voucher,
        share: voucher.amount,
      }));
      return debtRows(c, debt, [...cash, ...waiting], uses.get(debt.id) ?? []);
    });
    if (!debts.length) {
      rows.push({
        ...blank(c, 'CUSTOMER', c.customer || 'Khách hàng'),
        note: noDebtNote(c),
      });
    }
    for (const invoice of orphans) {
      const out = invoice.direction === 'OUT';
      const target = out
        ? rows.find((r) => r.category === 'CUSTOMER' && !r.invoiceId)
        : undefined;
      const row =
        target ??
        blank(
          c,
          out ? 'CUSTOMER' : 'SUPPLIER',
          (out ? c.customer : invoice.party) || 'Chưa rõ',
        );
      row.invoiceId = invoice.id;
      row.invoiceCode = invoice.code;
      if (!target) {
        row.note = 'Hóa đơn gắn phiếu, phiếu chưa có khoản nợ tương ứng';
        rows.push(row);
      }
    }
    return rows;
  });
}
