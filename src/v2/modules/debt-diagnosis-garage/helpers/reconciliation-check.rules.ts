import { compact, sameAmount } from './diagnosis-bank-match.rules';
import { debtState, type DebtSide } from './reconciliation-debt.rules';

/** PASS đạt, FAIL không đạt, NA không xét (không áp dụng cho phiếu này). */
export type CheckState = 'PASS' | 'FAIL' | 'NA';

export interface ReconciliationCheck {
  id: string;
  label: string;
  state: CheckState;
  /** Số liệu đã so, chữ cho người đọc. */
  detail: string;
}

/**
 * NEED: phải xuất, chưa xuất. UNLINKED: có hóa đơn ghi đúng mã phiếu nhưng chưa gắn.
 * NONE: không yêu cầu, chưa xuất. DIFF: đã xuất, lệch tiền. DONE: đã xuất, đủ tiền.
 */
export type InvoiceStatus = 'NEED' | 'UNLINKED' | 'NONE' | 'DIFF' | 'DONE';

export interface CaseCheckInput {
  /** Phiếu chọn "Khách muốn xuất hóa đơn". */
  invoiceRequired: boolean;
  /** Hóa đơn đang gắn và còn hiệu lực. */
  invoiceCount: number;
  invoiceTotal: number;
  /** Hóa đơn ghi đúng mã phiếu nhưng chưa gắn phiếu nào. */
  unlinkedCount: number;
  total: number;
  paid: number;
  receivable: number;
  customer: DebtSide;
  insurer: DebtSide;
  payable: DebtSide;
  /** Phiếu loại khỏi công nợ. */
  excluded: boolean;
  receiptCount: number;
  receiptsWithLine: number;
  /** null: phiếu không có ở V1. */
  v1: { total: number; paid: number; receivable: number } | null;
  /** Liên kết hóa đơn, sao kê cần có ở V2 và số đã gắn đúng. */
  links: { invoices: number; receipts: number };
  linksV2: { invoices: number; receipts: number };
}

const vnd = (n: number) => Math.round(n).toLocaleString('vi-VN');

export function invoiceStatus(
  c: Pick<
    CaseCheckInput,
    | 'invoiceRequired'
    | 'invoiceCount'
    | 'invoiceTotal'
    | 'unlinkedCount'
    | 'total'
  >,
): InvoiceStatus {
  if (c.invoiceCount) {
    return sameAmount(c.invoiceTotal, c.total) ? 'DONE' : 'DIFF';
  }
  if (c.unlinkedCount) return 'UNLINKED';
  return c.invoiceRequired ? 'NEED' : 'NONE';
}

export function checkCase(c: CaseCheckInput): ReconciliationCheck[] {
  const checks: ReconciliationCheck[] = [];
  const add = (
    id: string,
    label: string,
    state: CheckState | boolean,
    detail: string,
  ) =>
    checks.push({
      id,
      label,
      state: typeof state === 'string' ? state : state ? 'PASS' : 'FAIL',
      detail,
    });

  const issued = c.invoiceCount > 0;
  if (issued) {
    add(
      'INVOICE',
      'Có hóa đơn',
      true,
      `Đã gắn ${c.invoiceCount} hóa đơn${c.invoiceRequired ? '' : ', dù phiếu không chọn xuất hóa đơn'}`,
    );
  } else if (c.unlinkedCount) {
    add(
      'INVOICE',
      'Có hóa đơn',
      false,
      `Có ${c.unlinkedCount} hóa đơn ghi đúng mã phiếu nhưng chưa gắn`,
    );
  } else {
    add(
      'INVOICE',
      'Có hóa đơn',
      c.invoiceRequired ? 'FAIL' : 'NA',
      c.invoiceRequired
        ? 'Phiếu chọn xuất hóa đơn nhưng chưa có hóa đơn'
        : 'Phiếu không chọn xuất hóa đơn',
    );
  }

  add(
    'INVOICE_AMOUNT',
    'Tiền hóa đơn',
    issued ? sameAmount(c.invoiceTotal, c.total) : 'NA',
    issued
      ? `Hóa đơn ${vnd(c.invoiceTotal)}, phiếu ${vnd(c.total)}, lệch ${vnd(c.invoiceTotal - c.total)}`
      : 'Chưa có hóa đơn để so',
  );

  // Đạt khi không còn thiếu; tiền dư ghi rõ số, không tính là không đạt
  const settled = (
    id: string,
    label: string,
    side: DebtSide,
    due: string,
    paid: string,
  ) => {
    const none = debtState(side) === 'NONE';
    const gap = [
      side.short ? `thiếu ${vnd(side.short)}` : '',
      side.over ? `dư ${vnd(side.over)}` : '',
    ]
      .filter(Boolean)
      .join(', ');
    add(
      id,
      label,
      c.excluded || none ? 'NA' : !side.short,
      c.excluded
        ? 'Phiếu không tính công nợ'
        : none
          ? `Không có khoản ${due.toLowerCase()}`
          : `${due} ${vnd(side.due)}, ${paid} ${vnd(side.paid)}${gap ? `, ${gap}` : ''}`,
    );
  };
  settled('CUSTOMER_PAID', 'KH trả đủ', c.customer, 'Phải thu', 'đã thu');
  settled('INSURER_PAID', 'BH trả đủ', c.insurer, 'Phải thu', 'đã thu');
  settled('PAYABLE_PAID', 'Trả đủ', c.payable, 'Phải trả', 'đã chi');

  const needLine = c.invoiceRequired || issued || c.unlinkedCount > 0;
  add(
    'STATEMENT',
    'Có sao kê',
    needLine && c.receiptCount ? c.receiptsWithLine === c.receiptCount : 'NA',
    !needLine
      ? 'Phiếu không xuất hóa đơn, không xét sao kê'
      : c.receiptCount
        ? `${c.receiptsWithLine}/${c.receiptCount} phiếu thu đã gắn sao kê`
        : 'Chưa có phiếu thu',
  );

  const diffs = c.v1
    ? (
        [
          ['Tiền phiếu', c.v1.total, c.total],
          ['Đã thu', c.v1.paid, c.paid],
          ['Còn phải thu', c.v1.receivable, c.receivable],
        ] as const
      ).filter(([, a, b]) => !sameAmount(a, b))
    : [];
  add(
    'V1_V2',
    'V1 = V2',
    !!c.v1 && !diffs.length,
    !c.v1
      ? 'Phiếu không có ở V1'
      : diffs.length
        ? diffs
            .map(([name, a, b]) => `${name} V1 ${vnd(a)}, V2 ${vnd(b)}`)
            .join('; ')
        : 'Tiền phiếu, đã thu, còn phải thu bằng nhau',
  );

  const need = c.links.invoices + c.links.receipts;
  add(
    'LINKED_V2',
    'Đã gắn ở V2',
    need ? c.linksV2.invoices + c.linksV2.receipts === need : 'NA',
    need
      ? `Hóa đơn ${c.linksV2.invoices}/${c.links.invoices}, sao kê ${c.linksV2.receipts}/${c.links.receipts}`
      : 'Không có liên kết nào để gắn',
  );
  return checks;
}

export function checkInvoice(i: {
  invoiceTotal: number;
  caseTotal: number;
  invoicePlate: string | null;
  casePlate: string | null;
}): ReconciliationCheck[] {
  const plate = compact(i.invoicePlate);
  return [
    {
      id: 'AMOUNT',
      label: 'Số tiền',
      state: sameAmount(i.invoiceTotal, i.caseTotal) ? 'PASS' : 'FAIL',
      detail: `Tổng hóa đơn của phiếu ${vnd(i.invoiceTotal)}, tiền phiếu ${vnd(i.caseTotal)}`,
    },
    {
      id: 'PLATE',
      label: 'Biển số',
      state: !plate ? 'NA' : plate === compact(i.casePlate) ? 'PASS' : 'FAIL',
      detail: plate
        ? `Hóa đơn ghi ${i.invoicePlate}, phiếu ghi ${i.casePlate ?? '(trống)'}`
        : 'Hóa đơn không ghi biển số',
    },
  ];
}

/** `line` null: phiếu thu chưa gắn sao kê. `signals` lấy từ `receiptLineSignals`. */
export function checkReceipt(r: {
  amount: number;
  casePlate: string | null;
  line: { amount: number; usedAmount: number; isInternal: boolean } | null;
  signals: readonly string[];
}): ReconciliationCheck[] {
  const { line } = r;
  if (!line) {
    const detail = 'Phiếu thu chưa gắn sao kê';
    return [
      { id: 'AMOUNT', label: 'Số tiền', state: 'NA', detail },
      { id: 'PLATE', label: 'Biển số', state: 'NA', detail },
      { id: 'SOURCE', label: 'Nguồn tiền', state: 'NA', detail },
    ];
  }
  const same = sameAmount(line.amount, r.amount);
  const over =
    line.usedAmount > line.amount && !sameAmount(line.usedAmount, line.amount);
  const hasPlate = r.signals.includes('PLATE');
  const otherPlate = r.signals.includes('OTHER_PLATE');
  return [
    {
      id: 'AMOUNT',
      label: 'Số tiền',
      // Một dòng sao kê trả nhiều phiếu: đạt khi các phiếu dùng không vượt số tiền của dòng
      state: !over && (same || line.usedAmount > r.amount) ? 'PASS' : 'FAIL',
      detail: `Phiếu thu ${vnd(r.amount)}, sao kê ${vnd(line.amount)}${same && !over ? '' : `, các phiếu đang dùng ${vnd(line.usedAmount)}`}`,
    },
    {
      id: 'PLATE',
      label: 'Biển số',
      state: hasPlate ? 'PASS' : otherPlate ? 'FAIL' : 'NA',
      detail: hasPlate
        ? `Nội dung có ${r.casePlate}`
        : otherPlate
          ? `Nội dung ghi biển số khác, phiếu ghi ${r.casePlate}`
          : 'Nội dung không ghi biển số',
    },
    {
      id: 'SOURCE',
      label: 'Nguồn tiền',
      state: line.isInternal ? 'FAIL' : 'PASS',
      detail: line.isInternal
        ? 'Dòng chuyển vốn nội bộ, không phải tiền khách trả'
        : 'Không phải dòng chuyển nội bộ',
    },
  ];
}
