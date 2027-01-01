import { statusLabel } from './reconciliation-garage-labels';
import {
  calculateWork,
  countedStatementAmount,
  WORK_BANK_METHOD,
  WORK_NO_DEBT,
  type WorkResult,
  type WorkUse,
} from './reconciliation-garage-work-calc.helper';
import {
  WORK_CASE_CANCELLED,
  WORK_CASE_DONE,
  type WorkSheetKey,
} from './reconciliation-garage-work-columns';
import {
  countedInvoiceAmount,
  voucherCategory,
} from './reconciliation-garage-work-rows.helper';
import {
  WORK_CATEGORY_LABELS,
  type WorkAccess,
  type WorkCase,
  type WorkInvoice,
  type WorkOutsideUse,
  type WorkRow,
  type WorkSources,
} from './reconciliation-garage-work.types';

export interface WorkWorkbookData {
  cases: WorkCase[];
  rows: WorkRow[];
  sources: WorkSources;
  access: WorkAccess;
}

export type WorkValue = string | number | Date | null;
/** Giá trị theo khóa cột. Cột có công thức thì đây là kết quả ghi sẵn. */
export type WorkLine = Record<string, WorkValue>;

const RATES = [0, 0.05, 0.08, 0.1];

const day = (iso: string | null): Date | null =>
  iso ? new Date(`${iso}T00:00:00Z`) : null;
/** Làm tròn như hàm ROUND của Excel: nửa đơn vị ra xa số 0. */
const round = (n: number) => Math.sign(n) * Math.round(Math.abs(n));
const cents = (n: number) => Math.round(n * 100) / 100;

const CASE_STATUS: Record<string, string> = {
  INTAKE: 'Tiếp nhận',
  QUOTED: 'Báo giá',
  IN_PROGRESS: 'Đang sửa',
  COMPLETED: WORK_CASE_DONE,
  CANCELLED: WORK_CASE_CANCELLED,
};

/** Thuế suất chuẩn gần nhất; thuế ghép nhiều mức thì để 0 và toàn bộ thuế nằm ở cột Điều chỉnh thuế. */
function nearestRate(preTax: number, vat: number): number {
  if (!preTax) return 0;
  const rate = vat / preTax;
  return RATES.find((r) => Math.abs(r - rate) < 0.002) ?? 0;
}

function workLines(rows: WorkRow[], result: WorkResult, cases: WorkCase[]) {
  const byCode = new Map(cases.map((c) => [c.code, c]));
  return rows.map((r, i): WorkLine => {
    const calc = result.rows[i];
    const info = byCode.get(r.caseCode);
    return {
      stt: i + 1,
      caseCode: r.caseCode,
      category: WORK_CATEGORY_LABELS[r.category],
      party: r.party,
      plate: info?.plate || '-',
      issues: info?.issuesInvoice ? 'Có' : 'Không',
      amount: r.amount,
      voucherCode: r.voucherCode,
      statementCode: r.statementCode,
      invoiceCode: r.invoiceCode,
      upload: '',
      note: r.note || null,
      voucherShare: r.voucherShare,
      invoiceShare: r.invoiceShare,
      rowKey: i + 1,
      ...calc,
      paid: calc.paid ?? '',
      left: calc.left ?? '',
      noInvoice: calc.noInvoice ?? '',
    };
  });
}

function infoLine(c: WorkCase, index: number, result: WorkResult): WorkLine {
  const own = result.cases.get(c.code)!;
  const preTax = cents(c.total - c.vat);
  const vatRate = nearestRate(preTax, c.vat);
  const { amount, paid, left } = own;
  const received = paid.CUSTOMER + paid.INSURER;
  const spent = paid.SUPPLIER + paid.COMMISSION;
  const payable = amount.SUPPLIER + amount.COMMISSION;
  const profit = c.status === 'COMPLETED' ? preTax - c.cost : 0;
  const none =
    !amount.CUSTOMER && !amount.INSURER && !payable && !received && !spent;
  return {
    stt: index + 1,
    caseCode: c.code,
    // Biển số trống phải là ô có chữ, để INDEX bên Đối soát không trả 0.
    plate: c.plate || '-',
    customer: c.customer,
    payer: c.insurer,
    model: c.model,
    chassis: c.chassis,
    classification: c.classification,
    status: CASE_STATUS[c.status] ?? c.status,
    caseDate: day(c.caseDate),
    completedDate: day(c.completedDate),
    issues: c.issuesInvoice ? 'Có' : 'Không',
    aging: c.agingDays,
    service: c.service,
    parts: c.parts,
    discount: cents(preTax - c.service - c.parts),
    preTax,
    vatRate,
    vatAdjust: cents(c.vat - round(preTax * vatRate)),
    vat: c.vat,
    total: c.total,
    receivableCustomer: amount.CUSTOMER,
    receivableInsurer: amount.INSURER,
    received,
    receivableLeft: left.CUSTOMER + left.INSURER,
    supplier: amount.SUPPLIER,
    commission: amount.COMMISSION,
    payable,
    paid: spent,
    payableLeft: left.SUPPLIER + left.COMMISSION,
    cost: c.cost,
    profit,
    margin: preTax ? profit / preTax : 0,
    verdict: none
      ? WORK_NO_DEBT
      : own.open
        ? `Còn ${own.open} hạng mục chưa khớp`
        : 'Khớp',
    branch: c.branch,
  };
}

const usageOf = (
  counted: number,
  use: WorkUse | undefined,
  none: string,
): WorkLine => ({
  counted,
  used: use?.amount ?? 0,
  left: counted - (use?.amount ?? 0),
  usedBy:
    [use?.caseCode, ...(use?.outside ?? [])].filter(Boolean).join(', ') || none,
});

function cashLines(data: WorkWorkbookData, result: WorkResult): WorkLine[] {
  const codes = new Map(data.cases.map((c) => [c.id, c.code]));
  const placed = new Map<string, WorkRow>();
  for (const r of data.rows) {
    if (r.voucherId && !placed.has(r.voucherId)) placed.set(r.voucherId, r);
  }
  return data.sources.vouchers.map((v) => {
    const row = placed.get(v.id);
    const cases = v.caseIds.map((id) => codes.get(id) ?? 'Phiếu ngoài file');
    const category = v.caseIds.length
      ? WORK_CATEGORY_LABELS[row?.category ?? voucherCategory(v)]
      : null;
    return {
      code: v.code,
      date: day(v.date),
      type: v.type === 'RECEIPT' ? 'Thu' : 'Chi',
      cases: [...new Set(cases)].join(', ') || null,
      category,
      party: v.party,
      content: v.content,
      method: v.method,
      amount: v.amount,
      status: statusLabel(v.status),
      place:
        v.method === WORK_BANK_METHOD ? 'Sao kê ngân hàng' : 'Ngoài sao kê',
      ...usageOf(
        v.status === 'PAID' ? v.amount : 0,
        result.used.cash.get(v.code),
        cases.length ? 'Chưa vào hạng mục' : 'Chưa gắn phiếu',
      ),
    };
  });
}

/** Phần đã dùng ngoài phạm vi, để web cộng lại khi người dùng điền thêm. */
const outsideOf = (use: WorkOutsideUse | undefined): WorkLine =>
  use ? { outsideUsed: use.amount, outsideBy: use.cases.join(', ') } : {};

const invoiceLine = (
  i: WorkInvoice,
  sources: WorkSources,
  result: WorkResult,
): WorkLine => ({
  code: i.code,
  date: day(i.date),
  party: i.party,
  taxCode: i.taxCode,
  preTax: i.preTax,
  vatRate: i.vatRate,
  vatAdjust: cents(i.vat - round(i.preTax * i.vatRate)),
  vat: i.vat,
  total: cents(i.preTax + i.vat),
  adjustment: i.adjustment || null,
  state: i.state,
  ...usageOf(
    countedInvoiceAmount(i),
    result.used.invoice.get(i.code),
    'Chưa gắn',
  ),
  ...outsideOf(sources.outside?.invoice.get(i.code)),
});

const bankLines = (sources: WorkSources, result: WorkResult): WorkLine[] =>
  sources.statements.map((s) => ({
    code: s.code,
    date: day(s.date),
    source: s.source === 'BANK' ? 'Ngân hàng' : 'Sổ quỹ',
    party: s.party,
    content: s.content,
    inflow: s.inflow,
    outflow: s.outflow,
    state: s.internal ? 'Chuyển nội bộ' : 'Tính đủ',
    ...usageOf(
      countedStatementAmount(s),
      result.used.statement.get(s.code),
      'Chưa gắn',
    ),
    ...outsideOf(sources.outside?.statement.get(s.code)),
  }));

/** Dữ liệu sáu sheet đối soát, một nguồn cho trang web và file của script đối soát tháng. */
export function buildWorkLines(
  data: WorkWorkbookData,
): Record<WorkSheetKey, WorkLine[]> {
  const { cases, rows, sources, access } = data;
  const result = calculateWork(rows, cases, sources, {
    statement: access.bank,
    invoice: access.invoices,
  });
  const invoices = (direction: WorkInvoice['direction']) =>
    sources.invoices
      .filter((i) => i.direction === direction)
      .map((i) => invoiceLine(i, sources, result));
  return {
    work: workLines(rows, result, cases),
    info: cases.map((c, i) => infoLine(c, i, result)),
    cash: cashLines(data, result),
    out: invoices('OUT'),
    in: invoices('IN'),
    bank: bankLines(sources, result),
  };
}
