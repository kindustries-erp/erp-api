import {
  countedInvoiceAmount,
  isStockParty,
} from './reconciliation-garage-work-rows.helper';
import {
  isReceivableCategory,
  type WorkCase,
  type WorkCategory,
  type WorkOutsideUse,
  type WorkRow,
  type WorkSources,
  type WorkStatement,
} from './reconciliation-garage-work.types';

export const WORK_BANK_METHOD = 'Chuyển khoản';
/** Lệch tối đa coi là khớp (làm tròn thuế). */
const TOLERANCE = 1;

/** Kết quả các ô công thức của một hàng Đối soát; `null` là ô trống. */
export interface WorkRowResult {
  cash: number;
  method: string;
  statement: number;
  invoice: number;
  noStatement: number;
  paid: number | null;
  left: number | null;
  noInvoice: number | null;
  verdict: string;
}

export interface WorkCaseResult {
  amount: Record<WorkCategory, number>;
  paid: Record<WorkCategory, number>;
  left: Record<WorkCategory, number>;
  open: number;
}

export interface WorkResult {
  rows: WorkRowResult[];
  cases: Map<string, WorkCaseResult>;
  /** Mã chứng từ → số đã dùng và phiếu đầu tiên đang dùng; chưa phiếu nào trong phạm vi dùng thì `caseCode` null. */
  used: Record<'cash' | 'statement' | 'invoice', Map<string, WorkUse>>;
}

export interface WorkUse {
  amount: number;
  caseCode: string | null;
  /** Phiếu ngoài phạm vi đang dùng. */
  outside: string[];
}

const outsideUses = (uses?: Map<string, WorkOutsideUse>) =>
  new Map<string, WorkUse>(
    [...(uses ?? [])].map(([code, { amount, cases }]) => [
      code,
      { amount, caseCode: null, outside: cases },
    ]),
  );

export const WORK_NO_DEBT = 'Chưa có công nợ';

export const countedStatementAmount = (s: WorkStatement) =>
  s.internal ? 0 : s.inflow + s.outflow;

const emptyByCategory = (): Record<WorkCategory, number> => ({
  CUSTOMER: 0,
  INSURER: 0,
  SUPPLIER: 0,
  COMMISSION: 0,
});

function verdict(input: {
  category: WorkCategory;
  need: number;
  paid: number;
  left: number;
  noStatement: number;
  noInvoice: number;
}): string {
  const { left, noStatement, noInvoice } = input;
  if (input.need === 0 && input.paid === 0) return WORK_NO_DEBT;
  const isIn = isReceivableCategory(input.category);
  const parts = [
    left > TOLERANCE ? (isIn ? 'Còn phải thu. ' : 'Còn phải trả. ') : '',
    left < -TOLERANCE ? (isIn ? 'Thu dư. ' : 'Chi dư. ') : '',
    noStatement > TOLERANCE ? 'Thiếu sao kê. ' : '',
    noInvoice > TOLERANCE ? 'Thiếu hóa đơn. ' : '',
  ].join('');
  return parts || 'Khớp';
}

/**
 * Tính sẵn kết quả của mọi công thức để mở file bằng ứng dụng không tính lại vẫn có số. Quy tắc phải khớp công thức
 * trong `reconciliation-garage-work-formulas.helper.ts`.
 */
export function calculateWork(
  rows: WorkRow[],
  cases: WorkCase[],
  sources: WorkSources,
  checks: { statement: boolean; invoice: boolean },
): WorkResult {
  const vouchers = new Map(sources.vouchers.map((v) => [v.code, v]));
  const statements = new Map(sources.statements.map((s) => [s.code, s]));
  const invoices = new Map(sources.invoices.map((i) => [i.code, i]));
  const issues = new Map(cases.map((c) => [c.code, c.issuesInvoice]));
  const groupKey = (r: WorkRow) =>
    `${r.caseCode}|${r.category}|${r.party.toLowerCase()}`;
  const need = new Map<string, number>();
  for (const r of rows) {
    need.set(groupKey(r), (need.get(groupKey(r)) ?? 0) + (r.amount ?? 0));
  }
  const totals = new Map<
    string,
    { cash: number; invoice: number; noStatement: number }
  >();
  const used: WorkResult['used'] = {
    cash: new Map(),
    statement: outsideUses(sources.outside?.statement),
    invoice: outsideUses(sources.outside?.invoice),
  };
  const use = (
    kind: keyof WorkResult['used'],
    code: string | null,
    amount: number,
    caseCode: string,
  ) => {
    if (!code) return;
    const now = used[kind].get(code);
    if (now) {
      now.amount += amount;
      now.caseCode ??= caseCode;
    } else used[kind].set(code, { amount, caseCode, outside: [] });
  };

  const results = rows.map((r): WorkRowResult => {
    const key = groupKey(r);
    const total = totals.get(key) ?? { cash: 0, invoice: 0, noStatement: 0 };
    totals.set(key, total);
    const voucher = vouchers.get(r.voucherCode ?? '');
    const cash = Math.min(
      voucher?.status === 'PAID' ? voucher.amount : 0,
      r.voucherShare ?? Infinity,
    );
    const line = statements.get(r.statementCode ?? '');
    const statement = line ? Math.min(cash, countedStatementAmount(line)) : 0;
    const doc = invoices.get(r.invoiceCode ?? '');
    const invoice = doc
      ? Math.max(
          0,
          Math.min(
            need.get(key)! - total.invoice,
            countedInvoiceAmount(doc),
            r.invoiceShare ?? Infinity,
          ),
        )
      : 0;
    const method = voucher?.method ?? '';
    const noStatement =
      checks.statement &&
      issues.get(r.caseCode) &&
      method.toLowerCase() === WORK_BANK_METHOD.toLowerCase()
        ? cash - statement
        : 0;
    total.cash += cash;
    total.invoice += invoice;
    total.noStatement += noStatement;
    use('cash', r.voucherCode, cash, r.caseCode);
    use('statement', r.statementCode, statement, r.caseCode);
    use('invoice', r.invoiceCode, invoice, r.caseCode);
    return {
      cash,
      method,
      statement,
      invoice,
      noStatement,
      paid: null,
      left: null,
      noInvoice: null,
      verdict: '',
    };
  });

  const byCase = new Map<string, WorkCaseResult>(
    cases.map((c) => [
      c.code,
      {
        amount: emptyByCategory(),
        paid: emptyByCategory(),
        left: emptyByCategory(),
        open: 0,
      },
    ]),
  );
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    const key = groupKey(r);
    if (seen.has(key)) return;
    seen.add(key);
    const total = totals.get(key)!;
    const amount = need.get(key)!;
    const noNeed =
      !checks.invoice ||
      !issues.get(r.caseCode) ||
      r.category === 'COMMISSION' ||
      isStockParty(r.party);
    const result = results[i];
    result.paid = total.cash;
    result.left = amount - total.cash;
    result.noInvoice = noNeed ? 0 : amount - total.invoice;
    result.verdict = verdict({
      category: r.category,
      need: amount,
      paid: total.cash,
      left: result.left,
      noStatement: total.noStatement,
      noInvoice: result.noInvoice,
    });
    const own = byCase.get(r.caseCode);
    if (!own) return;
    own.amount[r.category] += amount;
    own.paid[r.category] += total.cash;
    own.left[r.category] += result.left;
    if (result.verdict.endsWith('. ')) own.open += 1;
  });
  return { rows: results, cases: byCase, used };
}
