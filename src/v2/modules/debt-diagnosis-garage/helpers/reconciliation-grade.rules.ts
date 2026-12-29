import { normalizeVietnamese } from '@/v2/core/platform/base/helpers/text-normalize.util';
import {
  bankLineSignals,
  compact,
  sameAmount,
} from './diagnosis-bank-match.rules';
import type { DiagnosisBankLine } from './diagnosis.types';

/** OK: có bằng chứng. REVIEW: gắn được nhưng kế toán cần xem. WRONG: gắn sai, không chép sang V2. */
export type ReconciliationGrade = 'OK' | 'REVIEW' | 'WRONG';

export interface GradeResult {
  grade: ReconciliationGrade;
  /** Căn cứ và điểm lệch, chữ cho người đọc. */
  reasons: string[];
}

export interface InvoiceLinkInput {
  caseCode: string;
  casePlate: string | null;
  caseTotal: number;
  /** Tổng các hóa đơn đang gắn vào phiếu. */
  linkedTotal: number;
  /** Số phiếu dịch vụ đang gắn hóa đơn này. */
  caseCount: number;
  invoicePlate: string | null;
  /** Số quyết toán và diễn giải trên hóa đơn. */
  invoiceText: string | null;
  invoiceAmount: number;
  customerDue: number;
  insurerDue: number;
  /** 3 điều chỉnh, 4 bị thay thế, 5 bị điều chỉnh, 6 hủy. */
  taxStatus: number | null;
  isDeleted: boolean;
}

export interface ReceiptLinkInput {
  caseCode: string;
  casePlate: string | null;
  customerName: string | null;
  receiptAmount: number;
  /** Tổng phiếu thu còn hiệu lực đang dùng dòng sao kê, gồm cả phiếu này. */
  usedAmount: number;
  invoices: { invoiceNo: string; buyerName: string | null; amount: number }[];
  line: DiagnosisBankLine;
}

const vnd = (n: number) => Math.round(n).toLocaleString('vi-VN');

/** Bỏ đuôi `-CopyN`: hóa đơn và nội dung chuyển khoản thường chỉ ghi mã gốc. */
export const baseCaseCode = (code: string): string =>
  code.replace(/-Copy\d*$/i, '');

/** Chữ chỉ loại hình công ty, dạng đã bỏ dấu, nối bằng `|` để ghép vào biểu thức. */
export const LEGAL_WORDS =
  'tong|cong ty|cty|ct|ctcp|tct|tnhh|mtv|co phan|cp|chi nhanh|cn|viet nam|vietnam|vn';

/** Bỏ chữ chỉ loại hình công ty để so tên: ngân hàng hay viết tắt hoặc cắt cụt. */
export function coreName(name: string | null | undefined): string {
  return normalizeVietnamese(name)
    .replace(new RegExp(`\\b(${LEGAL_WORDS})\\b`, 'g'), ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function gradeInvoiceLink(i: InvoiceLinkInput): GradeResult {
  if (i.isDeleted || i.taxStatus === 4 || i.taxStatus === 6) {
    return {
      grade: 'WRONG',
      reasons: ['Hóa đơn đã xóa, hủy hoặc bị thay thế'],
    };
  }
  if (i.caseCount > 1) {
    return {
      grade: 'WRONG',
      reasons: [`Hóa đơn đang gắn ${i.caseCount} phiếu dịch vụ`],
    };
  }
  const plateOk =
    compact(i.casePlate) !== '' &&
    compact(i.casePlate) === compact(i.invoicePlate);
  const codeOk = compact(i.invoiceText).includes(
    compact(baseCaseCode(i.caseCode)),
  );
  const amountOk = [i.caseTotal, i.customerDue, i.insurerDue].some(
    (n) => n > 0 && sameAmount(n, i.invoiceAmount),
  );
  const reasons: string[] = [];
  if (codeOk) reasons.push('Đúng mã phiếu');
  if (plateOk) reasons.push('Đúng biển số');
  if (amountOk) reasons.push('Đúng số tiền');
  if (!plateOk && !codeOk && !amountOk) {
    return {
      grade: 'WRONG',
      reasons: ['Không khớp mã phiếu, biển số và số tiền'],
    };
  }
  const issues: string[] = [];
  if (!plateOk && i.invoicePlate) {
    issues.push(`Hóa đơn ghi xe ${i.invoicePlate}, phiếu ghi ${i.casePlate}`);
  }
  if (!plateOk && !codeOk) issues.push('Chỉ khớp số tiền');
  const diff = i.linkedTotal - i.caseTotal;
  if (!sameAmount(diff, 0)) {
    issues.push(`Tổng hóa đơn lệch phiếu ${vnd(diff)}`);
  }
  if (i.taxStatus === 5) issues.push('Hóa đơn đã bị điều chỉnh');
  return {
    grade: issues.length ? 'REVIEW' : 'OK',
    reasons: [...reasons, ...issues],
  };
}

/** Dấu hiệu trong nội dung sao kê so với phiếu: biển số, mã phiếu, biển số khác. */
export function receiptLineSignals(
  r: Pick<ReceiptLinkInput, 'caseCode' | 'casePlate' | 'customerName' | 'line'>,
) {
  return bankLineSignals(
    r.line,
    {
      id: '',
      code: r.caseCode,
      plate: r.casePlate,
      customerName: r.customerName,
      insurerName: null,
      issuedDate: '',
      completedDate: null,
      total: 0,
      hasVatInvoice: true,
    },
    [],
  );
}

export function gradeReceiptLink(r: ReceiptLinkInput): GradeResult {
  const { line } = r;
  if (line.isInternal) {
    return {
      grade: 'WRONG',
      reasons: ['Dòng chuyển vốn nội bộ, không phải tiền khách trả'],
    };
  }
  if (r.usedAmount > line.amount && !sameAmount(r.usedAmount, line.amount)) {
    return {
      grade: 'WRONG',
      reasons: [
        `Các phiếu thu dùng ${vnd(r.usedAmount)}, vượt số tiền dòng sao kê ${vnd(line.amount)}`,
      ],
    };
  }
  const signals = receiptLineSignals(r);
  const text = normalizeVietnamese(line.description);
  // Số hóa đơn đứng riêng cũng tính khi đúng luôn số tiền: nội dung hay ghi "hds 1236", "HD so 1266".
  const byInvoice = r.invoices.find(
    (i) =>
      i.invoiceNo.length >= 3 &&
      sameAmount(i.amount, r.receiptAmount) &&
      ` ${text} `.includes(` ${i.invoiceNo} `),
  );
  const strong: string[] = [];
  if (signals.includes('PLATE')) strong.push('Nội dung có biển số');
  if (signals.includes('CASE_CODE')) strong.push('Nội dung có mã phiếu');
  if (byInvoice) strong.push(`Nội dung có số hóa đơn ${byInvoice.invoiceNo}`);

  const sender = coreName(`${line.senderName ?? ''} ${line.description ?? ''}`);
  // Tên ngắn ("urc") chỉ tính khi đứng thành từ riêng; tên dài so cả khi ngân hàng bỏ dấu cách.
  const nameOk = [r.customerName, ...r.invoices.map((i) => i.buyerName)]
    .map(coreName)
    .some(
      (n) =>
        n.length >= 3 &&
        (` ${sender} `.includes(` ${n} `) ||
          (n.length >= 8 && compact(sender).includes(compact(n)))),
    );
  if (nameOk) strong.push('Đúng tên người trả');

  const shared = !sameAmount(line.amount, r.receiptAmount)
    ? [`Dòng ${vnd(line.amount)} dùng chung nhiều phiếu`]
    : [];
  const hasStrong =
    signals.includes('PLATE') || signals.includes('CASE_CODE') || !!byInvoice;
  if (hasStrong) return { grade: 'OK', reasons: [...strong, ...shared] };

  const issues = signals.includes('OTHER_PLATE')
    ? ['Nội dung ghi biển số khác']
    : ['Nội dung không có biển số hay số hóa đơn'];
  return {
    grade: 'REVIEW',
    reasons: [
      ...(strong.length ? strong : ['Chỉ khớp số tiền và bên trả']),
      ...issues,
      ...shared,
    ],
  };
}
