import type { DataSource } from 'typeorm';
import { calculateWork } from '../../src/v2/modules/cashflow-garage/reconciliation/helpers/reconciliation-garage-work-calc.helper';
import {
  buildWorkRows,
  countedInvoiceAmount,
} from '../../src/v2/modules/cashflow-garage/reconciliation/helpers/reconciliation-garage-work-rows.helper';
import {
  isReceivableCategory,
  WORK_CATEGORY_LABELS,
  type WorkCategory,
  type WorkInvoice,
  type WorkRow,
  type WorkStatement,
  type WorkVoucher,
} from '../../src/v2/modules/cashflow-garage/reconciliation/helpers/reconciliation-garage-work.types';
import { buildWorkCases } from '../../src/v2/modules/cashflow-garage/reconciliation/helpers/reconciliation-garage-work-cases.helper';
import { PeriodPnlQueryService } from '../../src/v2/modules/cases-garage/services/period-pnl-query.service';
import { ReconciliationGarageSourcesService } from '../../src/v2/modules/cashflow-garage/reconciliation/services/reconciliation-garage-sources.service';
import {
  documentUse,
  isVinfastSeller,
  needsStatement,
  verdictLabels,
  type DocumentUse,
} from '../../src/v2/modules/debt-diagnosis-garage/helpers/reconciliation-document.rules';
import {
  CASE_AGING_SQL,
  INVOICE_USE_SQL,
  STATEMENT_USE_SQL,
  VOUCHER_USE_SQL,
} from './queries';
import { mask } from './match';
import { buildSheets, type Sheet } from './sheets';

type Row = Record<string, any>;
export type Query = (sql: string, params: unknown[]) => Promise<Row[]>;

/** Một hàng của bảng Đối soát, cùng cách chia với sheet "Đối soát" của file Excel (KINDU-6942). */
export interface WorkItem {
  caseId: string;
  /** Hàng đầu của khoản: có số phải thu trả và kết luận. */
  first: boolean;
  category: WorkCategory;
  label: string;
  party: string;
  receivable: boolean;
  issuesInvoice: boolean;
  amount: number;
  voucher?: WorkVoucher;
  cash: number;
  statement?: WorkStatement;
  statementAmount: number;
  invoice?: WorkInvoice;
  invoiceAmount: number;
  paid: number;
  left: number;
  noStatement: number;
  noInvoice: number;
  /** Kết luận của cả khoản, có ở mọi hàng để lọc. */
  verdicts: string[];
  note: string;
}

interface Use {
  cases: string[];
  docs: string[];
  used: number;
  left: number;
  use: DocumentUse;
}
export interface WorkDocuments {
  vouchers: (WorkVoucher & Use & { text: string })[];
  statements: (WorkStatement & Use)[];
  invoices: (WorkInvoice & Use & { counted: number; total: number })[];
}

export interface Work {
  items: WorkItem[];
  documents: WorkDocuments;
  sheets: Sheet[];
}

/** Phương thức mà bộ tính của file Excel coi là có sao kê. */
const BANK_METHOD = 'Chuyển khoản';

/**
 * Bảng Đối soát và chứng từ trong kỳ, tính bằng đúng các hàm của file Excel để hai bên không lệch quy tắc. Không gọi
 * dịch vụ xuất Excel vì nó lưu một lô vào DB. Hai chỗ khác Excel: quẹt thẻ POS cũng phải có sao kê, và phiếu đã gắn
 * hóa đơn thì coi là có xuất hóa đơn dù ô trên phiếu chưa tick.
 */
export async function loadWork(
  cases: Row[],
  month: string,
  run: Query,
): Promise<Work> {
  // Một kết nối chỉ chạy một câu một lúc: xếp hàng các câu mà dịch vụ gọi song song
  let queue: Promise<unknown> = Promise.resolve();
  const query: Query = (sql, params) => {
    const next = queue.then(() => run(sql, params));
    queue = next.catch(() => undefined);
    return next;
  };
  // Chỉ dùng phần đọc; các dịch vụ quyền và chi phí chung không được gọi tới
  const db = { query } as unknown as DataSource;
  const service = new ReconciliationGarageSourcesService(
    db,
    undefined as never,
    undefined as never,
  );
  const [y, m] = month.split('-').map(Number);
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const ids: string[] = cases.map((c) => c.id);
  const flags = await service.caseFlags(ids);
  const pnl = new Map(
    (
      await new PeriodPnlQueryService(
        db,
        undefined as never,
      ).loadCasePnlRowsByIds(ids)
    ).map((r) => [r.caseId ?? '', r]),
  );
  const dates = new Map(
    (await query(CASE_AGING_SQL, [ids])).map((r) => [r.id, r]),
  );
  // Hai phiếu trùng mã: thêm số thứ tự để bộ tính, vốn nối theo mã, không cộng lẫn
  const seen = new Map<string, number>();
  const codeOf = (code: string) => {
    const n = (seen.get(code) ?? 0) + 1;
    seen.set(code, n);
    return n > 1 ? `${code} (${n})` : code;
  };
  const infos = cases.map((c) => ({
    id: c.id as string,
    code: codeOf(c.code),
    accountKey: '',
    branchId: null,
    status: 'COMPLETED',
    plate: c.plate ?? '',
    customer: c.customer ?? '',
    caseDate: dates.get(c.id)?.caseDate ?? c.completed,
    caseTotal: c.total,
    received: c.paidV2,
    outstanding: c.receivableV2,
  }));
  const loaded = await service.load(
    infos,
    flags,
    { from: `${month}-01`, to },
    { invoices: true, bank: true, cash: true },
  );
  const sources = {
    ...loaded,
    invoices: loaded.invoices.filter(
      (i) => i.direction === 'OUT' || !isVinfastSeller(i.party),
    ),
  };
  const linked = new Set(sources.invoiceLinks.map((l) => l.caseId));
  const workCases = buildWorkCases(infos, pnl, flags).map((c) => ({
    ...c,
    agingDays: dates.get(c.id)?.aging ?? null,
    issuesInvoice: c.issuesInvoice || linked.has(c.id),
  }));
  const rows = dropEmpty(buildWorkRows(workCases, sources));
  const checked = {
    ...sources,
    vouchers: sources.vouchers.map((v) =>
      needsStatement(v.method) ? { ...v, method: BANK_METHOD } : v,
    ),
  };
  const result = calculateWork(rows, workCases, checked, {
    statement: true,
    invoice: true,
  });

  const vouchers = new Map(sources.vouchers.map((v) => [v.id, v]));
  const statements = new Map(sources.statements.map((s) => [s.code, s]));
  const invoices = new Map(sources.invoices.map((i) => [i.id, i]));
  const issues = new Map(workCases.map((c) => [c.id, c.issuesInvoice]));
  const items: WorkItem[] = [];
  let head: WorkItem | undefined;
  let key = '';
  rows.forEach((r, i) => {
    const x = result.rows[i];
    const own = `${r.caseId}|${r.category}|${r.party.toLowerCase()}`;
    const first = own !== key;
    key = own;
    const item: WorkItem = {
      caseId: r.caseId,
      first,
      category: r.category,
      label: WORK_CATEGORY_LABELS[r.category],
      party: r.party,
      receivable: isReceivableCategory(r.category),
      issuesInvoice: issues.get(r.caseId) ?? false,
      amount: r.amount ?? 0,
      voucher: r.voucherId ? vouchers.get(r.voucherId) : undefined,
      cash: x.cash,
      statement: r.statementCode ? statements.get(r.statementCode) : undefined,
      statementAmount: x.statement,
      invoice: r.invoiceId ? invoices.get(r.invoiceId) : undefined,
      invoiceAmount: x.invoice,
      paid: x.paid ?? 0,
      left: x.left ?? 0,
      noStatement: x.noStatement,
      noInvoice: x.noInvoice ?? 0,
      verdicts: verdictLabels(x.verdict),
      note: r.note,
    };
    if (first || !head) head = item;
    else {
      // Thiếu sao kê tính theo từng phiếu thu chi: dồn về hàng đầu cho đủ cả khoản
      head.noStatement += item.noStatement;
      item.noStatement = 0;
      item.verdicts = head.verdicts;
    }
    items.push(item);
  });

  const documents = await loadDocuments(sources, query);
  return {
    items,
    documents,
    sheets: buildSheets({
      cases: workCases,
      rows,
      sources: checked,
      documents,
    }),
  };
}

/** Khoản 0 đồng, không chứng từ nào: bỏ, trừ khi phiếu không còn hàng nào khác. */
function dropEmpty(rows: WorkRow[]): WorkRow[] {
  const empty = (r: WorkRow) =>
    !r.amount && !r.voucherId && !r.invoiceId && !r.statementCode;
  const kept = new Set(rows.filter((r) => !empty(r)).map((r) => r.caseId));
  return rows.filter((r) => {
    if (!empty(r)) return true;
    if (kept.has(r.caseId)) return false;
    kept.add(r.caseId);
    return true;
  });
}

async function loadDocuments(
  sources: {
    vouchers: WorkVoucher[];
    statements: WorkStatement[];
    invoices: WorkInvoice[];
  },
  query: Query,
): Promise<WorkDocuments> {
  const uses = async (sql: string, docs: { id: string }[]) =>
    new Map((await query(sql, [docs.map((d) => d.id)])).map((r) => [r.id, r]));
  const use = (row: Row | undefined, counted: number): Use => {
    const used = row?.used ?? 0;
    const cases: string[] = row?.cases ?? [];
    return {
      cases,
      docs: row?.docs ?? [],
      used,
      left: counted - used,
      use: documentUse({ counted, used, linked: cases.length > 0 }),
    };
  };
  const cash = await uses(VOUCHER_USE_SQL, sources.vouchers);
  const bank = await uses(STATEMENT_USE_SQL, sources.statements);
  const bills = await uses(INVOICE_USE_SQL, sources.invoices);
  return {
    vouchers: sources.vouchers.map((v) => {
      const row = cash.get(v.id);
      return {
        ...v,
        ...use(row, v.status === 'PAID' ? v.amount : 0),
        text: mask([v.content, row?.note].filter(Boolean).join(' | ')),
      };
    }),
    statements: sources.statements.map((s) => ({
      ...s,
      content: mask(s.content),
      ...use(bank.get(s.id), s.internal ? 0 : s.inflow + s.outflow),
    })),
    invoices: sources.invoices.map((i) => {
      const counted = countedInvoiceAmount(i);
      return {
        ...i,
        counted,
        total: i.preTax + i.vat,
        ...use(bills.get(i.id), counted),
      };
    }),
  };
}
