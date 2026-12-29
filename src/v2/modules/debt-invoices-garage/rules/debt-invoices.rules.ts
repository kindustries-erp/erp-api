import type {
  DebtInvoiceCrossStatementDto,
  DebtInvoiceReviewReason,
  DebtInvoiceStatus,
  DebtInvoiceSuggestionDto,
} from '../dto/debt-invoices-response.types';

/** Lệch tối đa coi là bằng nhau (làm tròn thuế). */
export const AMOUNT_TOLERANCE = 1;

export interface DebtForInvoice {
  id: string;
  direction: 'RECEIVABLE' | 'PAYABLE';
  partyType: string;
  partyKey: string;
  originalAmount: number;
  /** Khoản nợ còn hiệu lực: chưa xóa, không VOID, không bị loại khỏi công nợ. */
  active: boolean;
}

export type DebtInvoiceKind = 'INVOICE' | 'STOCK' | 'COMMISSION';

const cents = (value: number) => Math.round(value * 100);
export const minus = (a: number, b: number) => (cents(a) - cents(b)) / 100;

/** Dòng nhà cung cấp không có khóa là phần vật tư xuất kho của phiếu, gồm cả phần chưa ghi tên NCC. */
export function debtInvoiceKind(
  debt: Pick<DebtForInvoice, 'partyType' | 'partyKey'>,
): DebtInvoiceKind {
  if (debt.partyType.startsWith('COMMISSION')) return 'COMMISSION';
  return debt.partyType === 'SUPPLIER' && !debt.partyKey ? 'STOCK' : 'INVOICE';
}

/** Lý do không cấn được hóa đơn vào khoản nợ; `null` là cấn được. */
export function debtInvoiceBlockedReason(debt: DebtForInvoice): string | null {
  const kind = debtInvoiceKind(debt);
  if (kind === 'COMMISSION') return 'Khoản hoa hồng không cấn hóa đơn';
  if (kind === 'STOCK') {
    return 'Vật tư xuất kho theo dõi hóa đơn ở đơn mua, không cấn ở đây';
  }
  if (!debt.active) {
    return 'Khoản nợ không còn hiệu lực. Phiếu xe ngoài phải gắn hóa đơn đầu ra vào phiếu trước';
  }
  return null;
}

export interface DebtInvoiceStatusInput {
  debt: DebtForInvoice;
  invoicedAmount: number;
  /** Có hóa đơn đã cấn nay bị xóa, hủy hoặc thay thế. */
  hasInactiveInvoice: boolean;
  /** Phiếu có xuất hóa đơn cho khách. */
  issuesInvoice: boolean;
}

export interface DebtInvoiceStatusResult {
  status: DebtInvoiceStatus;
  reviewReasons: DebtInvoiceReviewReason[];
  missingAmount: number;
  canAllocate: boolean;
}

export function debtInvoiceStatus(
  input: DebtInvoiceStatusInput,
): DebtInvoiceStatusResult {
  const { debt, invoicedAmount, hasInactiveInvoice, issuesInvoice } = input;
  const gap = minus(debt.originalAmount, invoicedAmount);
  const missingAmount = Math.max(0, gap);
  const canAllocate = missingAmount > 0 && !debtInvoiceBlockedReason(debt);

  const reviewReasons: DebtInvoiceReviewReason[] = [];
  if (invoicedAmount > 0) {
    if (hasInactiveInvoice) reviewReasons.push('INVOICE_INACTIVE');
    if (!debt.active) reviewReasons.push('DEBT_INACTIVE');
    else if (gap < -AMOUNT_TOLERANCE) reviewReasons.push('OVER_ALLOCATED');
  }
  const status = ((): DebtInvoiceStatus => {
    if (reviewReasons.length) return 'REVIEW';
    const kind = debtInvoiceKind(debt);
    if (kind !== 'INVOICE') return kind;
    if (invoicedAmount > 0) {
      return gap <= AMOUNT_TOLERANCE ? 'FULL' : 'PARTIAL';
    }
    return debt.direction === 'RECEIVABLE' && !issuesInvoice
      ? 'NOT_ISSUED'
      : 'NONE';
  })();
  return { status, reviewReasons, missingAmount, canAllocate };
}

export interface LinkedInvoiceForMatch {
  invoiceId: string;
  direction: 'RECEIVABLE' | 'PAYABLE';
  code: string;
  issueDate: string | null;
  partnerName: string | null;
  remaining: number;
}

export interface DebtForMatch {
  debtId: string;
  direction: 'RECEIVABLE' | 'PAYABLE';
  missingAmount: number;
  canAllocate: boolean;
}

/**
 * Đề xuất ghép hóa đơn đã gắn vào phiếu với khoản nợ. Chỉ nhận cặp một-một: số còn lại của hóa đơn bằng số
 * còn thiếu của đúng một khoản, và khoản đó cũng chỉ khớp một hóa đơn. Trùng số tiền thì để người dùng tự chọn.
 */
export function suggestDebtInvoices(
  invoices: LinkedInvoiceForMatch[],
  debts: DebtForMatch[],
): DebtInvoiceSuggestionDto[] {
  const matches = (i: LinkedInvoiceForMatch, d: DebtForMatch) =>
    i.remaining > 0 &&
    d.canAllocate &&
    i.direction === d.direction &&
    Math.abs(minus(i.remaining, d.missingAmount)) <= AMOUNT_TOLERANCE;
  return invoices.flatMap((invoice) => {
    const fit = debts.filter((d) => matches(invoice, d));
    if (fit.length !== 1) return [];
    const [debt] = fit;
    if (invoices.filter((i) => matches(i, debt)).length !== 1) return [];
    const { invoiceId, code, issueDate, partnerName, remaining } = invoice;
    return [
      {
        debtId: debt.debtId,
        invoiceId,
        code,
        issueDate,
        partnerName,
        amount: Math.min(remaining, debt.missingAmount),
      },
    ];
  });
}

/** Hóa đơn mà dòng sao kê trả cho khoản nợ `debtId` đang cấn vào. */
export interface StatementInvoiceRow {
  debtId: string;
  statementCode: string;
  invoiceId: string;
  invoiceCode: string;
}

/**
 * Sao kê trả cho khoản này nhưng lại cấn vào hóa đơn thuộc khoản khác của phiếu. Hóa đơn chia cho cả hai
 * khoản, hoặc chưa cấn vào khoản nào, thì không cảnh báo.
 */
export function crossStatements(
  debtId: string,
  statements: StatementInvoiceRow[],
  allocations: { debtId: string; invoiceId: string }[],
): DebtInvoiceCrossStatementDto[] {
  return statements
    .filter((s) => s.debtId === debtId)
    .flatMap(({ statementCode, invoiceId, invoiceCode }) => {
      const owners = allocations.filter((a) => a.invoiceId === invoiceId);
      if (!owners.length || owners.some((a) => a.debtId === debtId)) return [];
      return [
        {
          statementCode,
          invoiceId,
          invoiceCode,
          otherDebtId: owners[0].debtId,
        },
      ];
    });
}
