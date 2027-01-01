import {
  checkCase,
  checkInvoice,
  checkReceipt,
  invoiceStatus,
  type CaseCheckInput,
  type InvoiceStatus,
  type ReconciliationCheck,
} from '../../src/v2/modules/debt-diagnosis-garage/helpers/reconciliation-check.rules';
import {
  gradeInvoiceLink,
  gradeReceiptLink,
  receiptLineSignals,
  type ReconciliationGrade,
} from '../../src/v2/modules/debt-diagnosis-garage/helpers/reconciliation-grade.rules';
import { buildDebts } from './debts';
import type { Work } from './work';
import { buildWorkPageRows } from './work-rows';
import type { DebtSide } from '../../src/v2/modules/debt-diagnosis-garage/helpers/reconciliation-debt.rules';
import {
  lines,
  mask,
  pairInvoices,
  statementText,
  total,
  voucherText,
} from './match';

type Row = Record<string, any>;

/** Trạng thái một dòng trên trang. MISSING: thiếu liên kết hoặc thiếu chứng từ. INFO: không cần đối soát.
 * FULL, SHORT, OVER: khoản công nợ đủ, còn thiếu, dư. FREE, PART, USED, EXCEED: chứng từ chưa gắn, dùng một phần,
 * dùng hết, dùng vượt. */
export type RowGrade =
  | ReconciliationGrade
  | 'MISSING'
  | 'INFO'
  | 'FULL'
  | 'SHORT'
  | 'OVER'
  | 'FREE'
  | 'PART'
  | 'USED'
  | 'EXCEED';

/** Ô thiếu/dư: hiện cả hai số, không bù qua lại. */
export interface Gap {
  short: number;
  over: number;
}

export interface PageRow {
  /** Khóa ổn định để giữ ô tick và ghi chú giữa các lần dựng trang. */
  key: string;
  grade: RowGrade;
  cells: (string | number | null | Gap)[];
  /** Bảng có cả thu và trả thì dòng tổng tách theo chiều này. */
  direction?: 'RECEIVABLE' | 'PAYABLE';
  /** Nhãn để lọc, ngoài tình trạng hóa đơn và chỉ tiêu. */
  tags?: string[];
  /** Mã phiếu dịch vụ, để ghim phiếu qua các bảng. Chứng từ dùng cho nhiều phiếu thì các mã cách nhau một dấu cách. */
  caseCode: string;
  /** Chấm từng chỉ tiêu; bảng không chấm thì bỏ trống. */
  checks?: ReconciliationCheck[];
  /** Chỉ có ở bảng Phiếu dịch vụ. */
  invoiceStatus?: InvoiceStatus;
  /** Chỉ có ở bảng Công nợ: hóa đơn cấn vào khoản này; vật tư kho và hoa hồng không theo dõi ở đây. */
  debtInvoice?: DebtSide | 'STOCK' | 'COMMISSION';
}

export const INVOICE_STATUS: Record<InvoiceStatus, string> = {
  NEED: 'Phải xuất, chưa xuất',
  UNLINKED: 'Có hóa đơn, chưa gắn',
  NONE: 'Không yêu cầu, chưa xuất',
  DIFF: 'Đã xuất, lệch tiền',
  DONE: 'Đã xuất',
};

const near = (a: number, b: number) => Math.abs(a - b) <= 1;
const sum = (rows: Row[], pick: (r: Row) => number) =>
  rows.reduce((t, r) => t + pick(r), 0);

const vnd = (n: number | null) => Math.round(n ?? 0).toLocaleString('vi-VN');

const v2State = (v1: boolean, v2: boolean, same = true) =>
  v2 ? (same ? 'Đã gắn' : 'Khác V1') : v1 ? 'Chưa gắn' : '';

export function buildReport(
  raw: {
    cases: Row[];
    invoices: Row[];
    vouchers: Row[];
    freeLines: Row[];
    debts: Row[];
  },
  work: Work,
) {
  const debts = buildDebts(raw.cases, raw.debts, raw.vouchers);
  const byId = new Map(raw.cases.map((c) => [c.id, c]));
  const of = (rows: Row[], id: string) => rows.filter((r) => r.caseId === id);
  const linked = raw.invoices.filter((i) => i.v1 || i.v2);
  // Đã xóa, bị thay thế (4) hoặc hủy (6) thì coi như chưa có hóa đơn
  const valid = linked.filter(
    (i) => !i.isDeleted && ![4, 6].includes(i.taxStatus),
  );

  const invoiceGrade = new Map<Row, { grade: RowGrade; reasons: string[] }>();
  for (const i of raw.invoices) {
    const c = byId.get(i.caseId)!;
    if (!i.v1 && !i.v2) {
      invoiceGrade.set(i, {
        grade: 'MISSING',
        reasons: ['Hóa đơn ghi đúng mã phiếu nhưng chưa gắn'],
      });
      continue;
    }
    // Liên kết trỏ tới hóa đơn không còn ở cả V2 lẫn V1
    if (i.missing) {
      invoiceGrade.set(i, {
        grade: 'WRONG',
        reasons: ['Không tìm thấy hóa đơn'],
      });
      continue;
    }
    invoiceGrade.set(
      i,
      gradeInvoiceLink({
        caseCode: c.code,
        casePlate: c.plate,
        caseTotal: c.total,
        linkedTotal: sum(of(linked, c.id), (x) => x.amount ?? 0),
        caseCount: i.caseCount,
        invoicePlate: i.plate,
        invoiceText: i.text,
        invoiceAmount: i.amount ?? 0,
        customerDue: c.customerDue,
        insurerDue: c.insurerDue,
        taxStatus: i.taxStatus,
        isDeleted: i.isDeleted,
      }),
    );
  }

  const receipts = raw.vouchers.filter((v) => v.type === 'RECEIPT');
  const payments = raw.vouchers.filter((v) => v.type === 'PAYMENT');
  const hasInvoice = (id: string) => byId.get(id)!.vat || of(linked, id).length;
  const receiptGrade = new Map<Row, { grade: RowGrade; reasons: string[] }>();
  const receiptSignals = new Map<Row, readonly string[]>();
  for (const v of receipts) {
    const c = byId.get(v.caseId)!;
    if (!v.lineId) {
      const need = hasInvoice(v.caseId);
      receiptGrade.set(v, {
        grade: need ? 'MISSING' : 'INFO',
        reasons: [
          need
            ? 'Phiếu có hóa đơn, thu chưa gắn sao kê'
            : 'Phiếu không xuất hóa đơn',
        ],
      });
      continue;
    }
    const link = {
      caseCode: c.code,
      casePlate: c.plate,
      customerName: c.customer,
      receiptAmount: v.amount,
      usedAmount: v.usedAmount,
      invoices: of(linked, c.id).map((i) => ({
        invoiceNo: i.no,
        buyerName: i.buyer,
        amount: i.amount,
      })),
      line: {
        id: v.lineId,
        code: v.lineCode,
        sourceType: v.sourceType,
        bankAccountId: null,
        date: v.lineDate,
        amount: v.lineAmount,
        senderName: v.sender,
        description: v.description,
        isInternal: v.isInternal,
        usedByOthers: 0,
        usedByCaseCodes: [],
        receiptCodes: [],
        confirmation: null,
      },
    };
    const graded = gradeReceiptLink(link);
    receiptSignals.set(v, receiptLineSignals(link));
    const better =
      graded.grade === 'WRONG' &&
      of(raw.freeLines, c.id).find(
        (l) => !l.isInternal && near(l.lineAmount, v.amount),
      );
    receiptGrade.set(v, {
      grade: graded.grade,
      reasons: better
        ? [
            ...graded.reasons,
            `Nên gắn dòng ${better.lineCode} ngày ${better.lineDate}`,
          ]
        : graded.reasons,
    });
  }

  const pairs = new Map(
    raw.cases.map((c) => [
      c.id,
      pairInvoices(of(linked, c.id), of(receipts, c.id)),
    ]),
  );

  const ORDER: RowGrade[] = ['WRONG', 'MISSING', 'REVIEW', 'OK', 'INFO'];
  const caseRows: PageRow[] = raw.cases.map((c) => {
    const inv = of(raw.invoices, c.id);
    const rec = of(receipts, c.id);
    const receivableV1 = Math.max(0, (c.totalV1 ?? 0) - c.paidV1);
    const notes: string[] = [];
    const grades: RowGrade[] = [
      ...inv.map((i) => invoiceGrade.get(i)!.grade),
      ...rec.map((r) => receiptGrade.get(r)!.grade),
    ];
    if (c.totalV1 === null) notes.push('Không có ở V1');
    else if (!near(c.total, c.totalV1)) notes.push('Tiền phiếu V1 khác V2');
    if (!near(receivableV1, c.receivableV2))
      notes.push('Còn phải thu V1 khác V2');
    if (!near(c.paidV1, c.paidV2)) notes.push('Đã thu V1 khác V2');
    if (notes.length) grades.push('WRONG');
    if (c.vat && !of(linked, c.id).length) {
      notes.push('Có VAT, chưa gắn hóa đơn');
      grades.push('MISSING');
    }
    const debt = debts.byCase.get(c.id)!;
    if (c.receivableV2 > 0) notes.push('Còn nợ');
    if (debt.swapped) notes.push('Có thể trừ nhầm khoản');
    if (debt.swapped || debt.loose) grades.push('REVIEW');
    if (debt.loose) notes.push(`Chi ${vnd(debt.loose)} chưa trừ vào khoản nào`);
    const grade = ORDER.find((g) => grades.includes(g)) ?? 'INFO';
    const withLine = rec.filter((r) => r.lineId);
    const links = of(linked, c.id);
    const input: CaseCheckInput = {
      invoiceRequired: c.vat,
      invoiceCount: of(valid, c.id).length,
      invoiceTotal: sum(of(valid, c.id), (i) => i.amount ?? 0),
      unlinkedCount: inv.length - links.length,
      total: c.total,
      paid: c.paidV2,
      receivable: c.receivableV2,
      customer: debt.customer,
      insurer: debt.insurer,
      payable: debt.payable,
      excluded: c.excluded,
      receiptCount: rec.length,
      receiptsWithLine: withLine.length,
      v1:
        c.totalV1 === null
          ? null
          : { total: c.totalV1, paid: c.paidV1, receivable: receivableV1 },
      links: { invoices: links.length, receipts: withLine.length },
      linksV2: {
        invoices: links.filter((i) => i.v2).length,
        receipts: withLine.filter(
          (r) => r.bankV2 && (!r.bankV1 || r.bankV1 === r.bankV2),
        ).length,
      },
    };
    const status = invoiceStatus(input);
    return {
      caseCode: c.code,
      checks: checkCase(input),
      invoiceStatus: status,
      tags: debt.tags,
      key: `case:${c.id}`,
      grade,
      cells: [
        c.code,
        c.plate,
        c.customer,
        c.completed,
        c.total,
        c.vat ? 'Có' : 'Không',
        INVOICE_STATUS[status],
        lines(inv, (i) => `${i.no}: ${vnd(i.amount)}`),
        input.invoiceTotal,
        input.invoiceCount ? input.invoiceTotal - c.total : null,
        lines(rec, (r) => `${r.code}: ${vnd(r.amount)}`),
        debt.customer.due,
        debt.customer.paid,
        debt.customer,
        debt.insurer.due,
        debt.insurer.paid,
        debt.insurer,
        sum(withLine, (r) => r.amount),
        debt.payable.due,
        debt.payable.paid,
        debt.payable,
        notes.join('; '),
      ],
    };
  });

  const invoiceRows: PageRow[] = raw.invoices.map((i) => {
    const c = byId.get(i.caseId)!;
    const g = invoiceGrade.get(i)!;
    const paid = pairs.get(c.id)!.receiptsOf(i);
    return {
      key: `inv:${i.caseId}:${i.id}`,
      caseCode: c.code,
      checks: checkInvoice({
        invoiceTotal: sum(of(valid, c.id), (x) => x.amount ?? 0) || i.amount,
        caseTotal: c.total,
        invoicePlate: i.plate,
        casePlate: c.plate,
      }),
      grade: g.grade,
      cells: [
        c.code,
        c.plate,
        c.customer,
        c.total,
        i.no,
        i.date,
        i.plate,
        i.buyer,
        i.description,
        i.amount,
        lines(paid, (r) => r.code),
        lines(paid, voucherText),
        total(paid, (r) => r.amount),
        lines(paid, (r) => r.lineCode),
        lines(paid, statementText),
        v2State(i.v1, i.v2),
        g.reasons.join('; '),
      ],
    };
  });

  const receiptRows: PageRow[] = receipts
    .filter((v) => v.lineId || hasInvoice(v.caseId))
    .map((v) => {
      const c = byId.get(v.caseId)!;
      const g = receiptGrade.get(v)!;
      const inv = pairs.get(c.id)!.invoicesOf(v);
      return {
        key: `rec:${v.id}`,
        caseCode: c.code,
        checks: checkReceipt({
          amount: v.amount,
          casePlate: c.plate,
          line: v.lineId
            ? {
                amount: v.lineAmount,
                usedAmount: v.usedAmount,
                isInternal: v.isInternal,
              }
            : null,
          signals: receiptSignals.get(v) ?? [],
        }),
        grade: g.grade,
        cells: [
          c.code,
          c.plate,
          v.code,
          v.payerType === 'BH' ? 'Bảo hiểm' : 'Khách',
          v.amount,
          v.date,
          voucherText(v),
          lines(inv, (i) => i.no),
          lines(inv, (i) => i.description),
          total(inv, (i) => i.amount),
          v.lineCode,
          v.lineDate,
          v.lineAmount,
          statementText(v),
          v2State(!!v.bankV1, !!v.bankV2, !v.bankV1 || v.bankV1 === v.bankV2),
          g.reasons.join('; '),
        ],
      };
    });

  const freeRows: PageRow[] = raw.freeLines
    .filter((l) => !l.isInternal)
    .map((l) => {
      const c = byId.get(l.caseId)!;
      return {
        key: `free:${l.caseId}:${l.lineId}`,
        caseCode: c.code,
        grade: 'REVIEW',
        cells: [
          c.code,
          c.plate,
          c.customer,
          c.receivableV2,
          l.lineCode,
          l.lineDate,
          l.lineAmount,
          statementText(l),
        ],
      };
    });

  const paymentRows: PageRow[] = payments.map((v) => {
    const c = byId.get(v.caseId)!;
    return {
      key: `pay:${v.id}`,
      caseCode: c.code,
      grade: 'INFO',
      cells: [
        c.code,
        c.plate,
        v.code,
        v.content,
        v.partner,
        mask(v.note),
        v.amount,
        v.looseAmount,
        v.date,
        v.method,
        v.bankV2 || v.bankV1 ? 'Có' : 'Chưa',
      ],
    };
  });

  const diff = (
    pick: (x: Work['items'][number]) => number,
    k: 'due' | 'paid',
  ) =>
    Math.round(
      work.items.reduce((t, x) => t + pick(x), 0) -
        debts.summary.groups.reduce((t, g) => t + g[k], 0),
    );
  const count = (rows: PageRow[], g: RowGrade) =>
    rows.filter((r) => r.grade === g).length;
  const withLine = receipts.filter((v) => v.lineId);
  return {
    raw,
    items: work.items,
    sheets: work.sheets,
    ...buildWorkPageRows(work, raw.cases),
    pairs,
    caseDebts: debts.byCase,
    caseRows,
    debtRows: debts.rows,
    debtSummary: debts.summary,
    invoiceRows,
    receiptRows,
    freeRows,
    paymentRows,
    totals: {
      // Hai số phải bằng 0: bảng Đối soát và sổ công nợ tính từ hai đường khác nhau
      itemDiff: {
        due: diff((x) => x.amount, 'due'),
        paid: diff((x) => x.paid, 'paid'),
      },
      cases: raw.cases.length,
      caseAmount: sum(raw.cases, (c) => c.total),
      receivableV1: sum(raw.cases, (c) =>
        Math.max(0, (c.totalV1 ?? 0) - c.paidV1),
      ),
      receivableV2: sum(raw.cases, (c) => c.receivableV2),
      payableV2: sum(raw.cases, (c) => c.payableV2),
      invoiceNeeded: caseRows.filter((r) => r.invoiceStatus === 'NEED').length,
      invoiceNeededAmount: sum(
        raw.cases.filter((_, i) => caseRows[i].invoiceStatus === 'NEED'),
        (c) => c.total,
      ),
      invoiceLinks: linked.length,
      invoiceLinksV2: linked.filter((i) => i.v2).length,
      receiptLinks: withLine.length,
      receiptLinksV2: withLine.filter((v) => v.bankV2).length,
      receiptAmount: sum(withLine, (v) => v.amount),
      invoices: {
        ok: count(invoiceRows, 'OK'),
        review: count(invoiceRows, 'REVIEW'),
        wrong: count(invoiceRows, 'WRONG'),
        missing: count(invoiceRows, 'MISSING'),
      },
      receipts: {
        ok: count(receiptRows, 'OK'),
        review: count(receiptRows, 'REVIEW'),
        wrong: count(receiptRows, 'WRONG'),
        missing: count(receiptRows, 'MISSING'),
      },
    },
  };
}

export type Report = ReturnType<typeof buildReport>;
