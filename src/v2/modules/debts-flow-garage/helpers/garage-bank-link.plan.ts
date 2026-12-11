/**
 * Kế hoạch gắn sao kê + cấn trừ HĐ cho phiếu thu garage (KINDU-3516, plan garage-debts-cleanup, Nhóm 1B).
 * Hàm thuần, không đụng DB: nhận sự thật đã đọc từ DB, trả về các bước cần làm hoặc lỗi.
 *
 * Ba chế độ:
 * - LINK_EXISTING: phiếu thu đã `PAID` (thiếu sao kê) → chỉ gắn sao kê + cấn trừ HĐ.
 * - CONVERT_EXPECTED: phiếu dự thu `EXPECTED` đúng số tiền → đổi nội dung, ngày theo sao kê, sang `PAID`, rồi gắn + cấn trừ.
 * - NEW_RECEIPT: chưa có phiếu thu nào đúng bên/số tiền → tạo dự thu, gắn sao kê, rồi chuyển `PAID` (thứ tự này để qua guard bằng chứng sao kê), cấn trừ HĐ.
 * - SPLIT_EXPECTED: phiếu dự thu gộp nhiều bên → giảm dự thu còn phần chưa thu, tạo phiếu thu `PAID` mới theo sao kê, gắn + cấn trừ.
 */

export type LinkMode =
  | 'LINK_EXISTING'
  | 'CONVERT_EXPECTED'
  | 'SPLIT_EXPECTED'
  | 'NEW_RECEIPT';

export interface LinkTarget {
  caseCode: string;
  invoiceNo: string;
  invoiceTotal: number;
  bankTxnId: string;
  bankAmount: number;
  /** Số tiền cả dòng sao kê khi dòng này dùng chung cho nhiều HĐ (mặc định = `bankAmount`). */
  bankRowAmount?: number;
  mode: LinkMode;
  /** Phiếu thu có sẵn (`PAID`) hoặc phiếu dự thu (`EXPECTED`) của phiếu dịch vụ. */
  voucherCode: string;
  payerType: 'KH' | 'BH';
}

export interface VoucherFact {
  id: string;
  voucherCode: string;
  voucherType: string;
  status: string;
  amount: number;
  caseCode: string | null;
  erpBankTransactionId: string | null;
}

export interface BankFact {
  id: string;
  creditAmount: number;
  /** Số phiếu thu/settlement/netoff khác đã dùng giao dịch này (không tính phiếu của chính mục tiêu). */
  usedByOthers: number;
  /** Tổng đã cấn trừ HĐ của giao dịch này. */
  netoffTotal: number;
}

export interface InvoiceFact {
  id: string;
  total: number;
  /** Tổng đã cấn trừ của HĐ (mọi giao dịch). */
  netoffTotal: number;
  /** Đã có bản ghi cấn trừ đúng cặp (HĐ, giao dịch). */
  netoffForBank: number;
}

export interface LinkFacts {
  voucher: VoucherFact | null;
  bank: BankFact | null;
  invoice: InvoiceFact | null;
  /** Đã có phiếu thu `PAID` của phiếu dịch vụ gắn đúng giao dịch này (chạy lại). */
  paidReceiptForBank: VoucherFact | null;
  /** Số dư phải thu còn lại của đúng bên trả (KH hoặc BH) trên phiếu dịch vụ. */
  openBalance: number;
}

export type LinkStep =
  | { kind: 'REDUCE_EXPECTED'; voucherId: string; newAmount: number }
  | { kind: 'CONVERT_EXPECTED'; voucherId: string }
  | { kind: 'CREATE_PAID_RECEIPT'; amount: number }
  | { kind: 'CREATE_EXPECTED_RECEIPT'; amount: number }
  | { kind: 'MARK_PAID' }
  | { kind: 'LINK_BANK' }
  | { kind: 'NETOFF'; amount: number };

export interface LinkPlan {
  target: LinkTarget;
  steps: LinkStep[];
  errors: string[];
  done: boolean;
}

const money = (n: number) => Math.round(n * 100) / 100;

export function planBankLink(target: LinkTarget, f: LinkFacts): LinkPlan {
  const errors: string[] = [];
  const steps: LinkStep[] = [];
  const fail = (m: string) => errors.push(m);

  if (!f.bank) fail('Không thấy giao dịch sao kê');
  else {
    const expectedRow = target.bankRowAmount ?? target.bankAmount;
    if (money(f.bank.creditAmount) !== money(expectedRow))
      fail(`Sao kê ${f.bank.creditAmount}, mong đợi ${expectedRow}`);
    if (f.bank.usedByOthers > 0)
      fail('Giao dịch sao kê đã gắn phiếu hoặc settlement khác');
  }
  if (!f.invoice) fail(`Không thấy HĐ ${target.invoiceNo} gắn phiếu dịch vụ`);
  else if (money(f.invoice.total) !== money(target.invoiceTotal))
    fail(
      `HĐ ${target.invoiceNo} ${f.invoice.total}, mong đợi ${target.invoiceTotal}`,
    );

  // Chạy lại: phiếu thu PAID đã gắn đúng sao kê, chỉ còn cấn trừ HĐ nếu thiếu.
  const alreadyReceipted =
    (target.mode === 'SPLIT_EXPECTED' || target.mode === 'NEW_RECEIPT') &&
    !!f.paidReceiptForBank;
  const isNew = target.mode === 'NEW_RECEIPT';
  const v = f.voucher;

  if (!v && !alreadyReceipted && !isNew)
    fail(`Không thấy phiếu ${target.voucherCode}`);
  if (!isNew && v && v.caseCode !== target.caseCode)
    fail(
      `Phiếu ${v.voucherCode} thuộc ${v.caseCode}, mong đợi ${target.caseCode}`,
    );
  if (!isNew && v && v.voucherType !== 'RECEIPT')
    fail(`Phiếu ${v.voucherCode} không phải phiếu thu`);

  if (errors.length) return { target, steps, errors, done: false };

  const bankOk = (id: string | null) => id === target.bankTxnId;
  let linkNeeded = true;

  if (isNew) {
    if (!alreadyReceipted) {
      if (money(target.bankAmount) <= 0)
        fail('Số tiền phiếu thu phải lớn hơn 0');
      steps.push({
        kind: 'CREATE_EXPECTED_RECEIPT',
        amount: target.bankAmount,
      });
      steps.push({ kind: 'LINK_BANK' });
      steps.push({ kind: 'MARK_PAID' });
      linkNeeded = false;
    } else {
      linkNeeded = !bankOk(f.paidReceiptForBank!.erpBankTransactionId);
    }
  } else if (target.mode === 'LINK_EXISTING') {
    if (v!.status !== 'PAID')
      fail(`Phiếu ${v!.voucherCode} ${v!.status}, cần PAID`);
    if (money(v!.amount) !== money(target.bankAmount))
      fail(
        `Phiếu ${v!.voucherCode} ${v!.amount}, mong đợi ${target.bankAmount}`,
      );
    if (v!.erpBankTransactionId && !bankOk(v!.erpBankTransactionId))
      fail(`Phiếu ${v!.voucherCode} đã gắn sao kê khác`);
    linkNeeded = !bankOk(v!.erpBankTransactionId);
  } else if (target.mode === 'CONVERT_EXPECTED') {
    if (v!.status === 'PAID') {
      if (!bankOk(v!.erpBankTransactionId))
        fail(`Phiếu ${v!.voucherCode} đã PAID nhưng không gắn đúng sao kê`);
      linkNeeded = !bankOk(v!.erpBankTransactionId);
    } else if (v!.status !== 'EXPECTED') {
      fail(`Phiếu ${v!.voucherCode} ${v!.status}, cần EXPECTED`);
    } else {
      if (money(v!.amount) !== money(target.bankAmount))
        fail(`Dự thu ${v!.amount}, mong đợi ${target.bankAmount}`);
      steps.push({ kind: 'CONVERT_EXPECTED', voucherId: v!.id });
    }
  } else if (!alreadyReceipted) {
    if (v!.status !== 'EXPECTED')
      fail(`Phiếu ${v!.voucherCode} ${v!.status}, cần EXPECTED`);
    const remainder = money(v!.amount - target.bankAmount);
    if (remainder <= 0)
      fail(`Dự thu ${v!.amount} không lớn hơn số đã thu ${target.bankAmount}`);
    if (money(f.openBalance) < money(target.bankAmount))
      fail(
        `Số dư phải thu ${target.payerType} ${f.openBalance} nhỏ hơn ${target.bankAmount}`,
      );
    steps.push({
      kind: 'REDUCE_EXPECTED',
      voucherId: v!.id,
      newAmount: remainder,
    });
    steps.push({ kind: 'CREATE_PAID_RECEIPT', amount: target.bankAmount });
  } else {
    linkNeeded = !bankOk(f.paidReceiptForBank!.erpBankTransactionId);
  }

  if (linkNeeded) steps.push({ kind: 'LINK_BANK' });

  if (f.invoice && f.bank && f.invoice.netoffForBank === 0) {
    const invoiceRoom = money(f.invoice.total - f.invoice.netoffTotal);
    const bankRoom = money(f.bank.creditAmount - f.bank.netoffTotal);
    const amount = Math.min(invoiceRoom, bankRoom, target.bankAmount);
    if (amount <= 0) fail('HĐ hoặc giao dịch sao kê đã cấn trừ hết');
    else steps.push({ kind: 'NETOFF', amount: money(amount) });
  }

  return {
    target,
    steps,
    errors,
    done: errors.length === 0 && steps.length === 0,
  };
}
