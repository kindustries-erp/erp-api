import type { Gap, PageRow, Report } from './build';
import { cellText } from './page';

type Row = Record<string, any>;

/** Nhận định viết tay theo mã phiếu (`nhan-dinh.json` cạnh trang): [tiêu đề, nội dung]. Thay lý do chấm tự động. */
export type Verdicts = Record<string, [string, string]>;

export interface Note {
  kind: 'LINK' | 'NEED' | 'DUE' | 'PAY';
  title: string;
  text: string;
}

const num = (n: number | null) => Math.round(n ?? 0).toLocaleString('vi-VN');
const day = (s: string | null) =>
  (s ?? '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3/$2/$1');
const last = (r: PageRow) => cellText(r.cells[r.cells.length - 1]);

/** Gom mọi dòng của một phiếu dịch vụ thành một thẻ. */
export function toCard(report: Report, c: Row, notes: Verdicts) {
  const { raw } = report;
  const of = (rows: Row[]) => rows.filter((r) => r.caseId === c.id);
  const row = report.caseRows.find((r) => r.key === `case:${c.id}`)!;
  const invoices = of(raw.invoices);
  const receipts = of(raw.vouchers).filter((v) => v.type === 'RECEIPT');
  const payments = of(raw.vouchers).filter((v) => v.type === 'PAYMENT');
  const free = of(raw.freeLines).filter((l) => !l.isInternal);
  const debt = report.caseDebts.get(c.id)!;
  const debts = report.debtRows.filter((r) => r.caseCode === c.code);
  const list: Note[] = [];
  const add = (kind: Note['kind'], title: string, t: string) =>
    list.push({ kind, title, text: t });

  const links: Note[] = [];
  for (const [rows, name] of [
    [report.invoiceRows, 'Hóa đơn'],
    [report.receiptRows, 'Phiếu thu'],
  ] as const) {
    for (const r of rows.filter(
      (x) =>
        x.caseCode === c.code &&
        ['REVIEW', 'WRONG', 'MISSING'].includes(x.grade),
    )) {
      links.push({
        kind: 'LINK',
        title: `${name} ${cellText(r.cells[name === 'Hóa đơn' ? 4 : 2])}`,
        text: `${last(r)}.`,
      });
    }
  }
  free.forEach((l) =>
    links.push({
      kind: 'LINK',
      title: 'Sao kê chưa dùng',
      text: `${l.lineCode} ngày ${day(l.lineDate)}, ${num(l.lineAmount)}, có biển số xe này.`,
    }),
  );
  const mine = notes[c.code];
  if (mine) add('LINK', mine[0], mine[1]);
  else list.push(...links);
  const v1 = last(row)
    .split('; ')
    .filter((x) => x.includes('V1'));
  if (v1.length) add('LINK', 'V1 khác V2', `${v1.join('; ')}.`);

  if (row.invoiceStatus === 'NEED')
    add(
      'NEED',
      'Phải xuất hóa đơn',
      `Phiếu có tính VAT, chưa xuất ${num(c.total)}.`,
    );
  if (row.invoiceStatus === 'UNLINKED')
    add(
      'NEED',
      'Hóa đơn chưa gắn',
      'Đã có hóa đơn ghi mã phiếu này nhưng chưa gắn.',
    );
  for (const [name, g] of [
    ['Khách', debt.customer],
    ['Bảo hiểm', debt.insurer],
  ] as const) {
    if (g.short)
      add(
        'DUE',
        `${name} còn thiếu ${num(g.short)}`,
        `Phải thu ${num(g.due)}, đã thu ${num(g.paid)}.`,
      );
    if (g.over)
      add(
        'DUE',
        `${name} trả dư ${num(g.over)}`,
        `Phải thu ${num(g.due)}, đã thu ${num(g.paid)}.`,
      );
  }
  if (debt.swapped) {
    const part = (k: 'short' | 'over', w: string) =>
      debts
        .filter((r) => r.direction === 'PAYABLE' && (r.cells[8] as Gap)[k])
        .map(
          (r) => `${cellText(r.cells[4])} ${w} ${num((r.cells[8] as Gap)[k])}`,
        )
        .join(', ');
    add(
      'PAY',
      'Có thể trừ nhầm khoản',
      `${part('short', 'còn thiếu')}; ${part('over', 'dư')}.`,
    );
  } else {
    if (debt.payable.short)
      add(
        'PAY',
        `Còn phải trả ${num(debt.payable.short)}`,
        `Phải trả ${num(debt.payable.due)}, đã trừ ${num(debt.payable.paid)}.`,
      );
    if (debt.payable.over)
      add(
        'PAY',
        `Chi dư ${num(debt.payable.over)}`,
        `Phải trả ${num(debt.payable.due)}, đã trừ ${num(debt.payable.paid)}.`,
      );
  }
  if (debt.loose)
    add(
      'PAY',
      `Chi ${num(debt.loose)} chưa trừ khoản nào`,
      'Phiếu chưa ghi khoản phải trả tương ứng.',
    );

  const kinds = new Set<string>(list.map((n) => n.kind));
  const groups = [
    ...kinds,
    ...(kinds.size ? ['TODO'] : row.invoiceStatus === 'NONE' ? [] : ['CLEAN']),
    ...(row.invoiceStatus === 'NONE' ? ['NONE'] : []),
  ];
  const pairs = report.pairs.get(c.id)!;
  const linked = invoices.filter((i) => i.v1 || i.v2);
  const strips: { receipt?: Row; invoices: Row[] }[] = receipts.map((r) => ({
    receipt: r,
    invoices: pairs.invoicesOf(r),
  }));
  // Một phiếu thu có thể trả nhiều hóa đơn, nên hóa đơn đã ghép không lặp lại ở dưới
  invoices
    .filter((i) => !linked.includes(i) || !pairs.receiptsOf(i).length)
    .forEach((i) => strips.push({ invoices: [i] }));
  if (!strips.length) strips.push({ invoices: [] });
  const rank = ['LINK', 'NEED', 'DUE', 'PAY'].findIndex((k) => kinds.has(k));
  return {
    c,
    items: report.items.filter((x) => x.caseId === c.id),
    row,
    invoices,
    payments,
    debt,
    debts,
    list,
    groups,
    strips,
    rank: rank < 0 ? 9 : rank,
  };
}
export type Card = ReturnType<typeof toCard>;
