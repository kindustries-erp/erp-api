import { BadRequestException } from '@nestjs/common';
import { toMoney } from '@/v2/core/flows/debts';
import {
  isDebtOffsetPayment,
  PAYMENT_CONTENT_ASSESSOR_COMMISSION,
  PAYMENT_CONTENT_BROKER_COMMISSION,
} from '../rules/cashflow-payment.rules';
import {
  planVoucherAllocation,
  type AllocationCandidate,
  type PlannedAllocation,
} from './voucher-allocation.planner';

/** Loại khoản nợ chọn được: hai loại đầu cho phiếu thu, còn lại cho phiếu chi. */
export const VOUCHER_DEBT_PARTY_TYPES = [
  'CUSTOMER',
  'INSURER',
  'SUPPLIER',
  'COMMISSION_BROKER',
  'COMMISSION_ASSESSOR',
] as const;
export type VoucherDebtPartyType = (typeof VOUCHER_DEBT_PARTY_TYPES)[number];

/**
 * Một khoản nợ người dùng chọn trong phiếu dịch vụ. Nhận diện theo loại đối tượng và `partyKey`,
 * không theo id dòng nợ, vì dòng nợ có thể bị VOID rồi dựng lại.
 */
export interface VoucherDebtLine {
  partyType: VoucherDebtPartyType;
  /** '' là dòng gốc (vật tư kho, khách, bảo hiểm); NCC gia công là mã đối tác. */
  partyKey?: string;
  amount: number;
  /** Người dùng đồng ý thu, chi quá số còn nợ của khoản này. */
  acceptOver?: boolean;
}

interface SplitWithLines {
  caseId: string;
  amount: number;
  debtLines?: VoucherDebtLine[] | null;
  otherAmount?: number;
  otherNote?: string | null;
}

type DebtCandidate = AllocationCandidate & { partyKey?: string | null };

const RECEIPT_TYPES: readonly string[] = ['CUSTOMER', 'INSURER'];
const COMMISSION_CONTENT: Partial<Record<VoucherDebtPartyType, string>> = {
  COMMISSION_BROKER: PAYMENT_CONTENT_BROKER_COMMISSION,
  COMMISSION_ASSESSOR: PAYMENT_CONTENT_ASSESSOR_COMMISSION,
};

export const debtLineKey = (line: {
  partyType: string;
  partyKey?: string | null;
}): string => `${line.partyType}|${line.partyKey ?? ''}`;

const sum = (rows: Array<{ amount: number }>): number =>
  toMoney(rows.reduce((total, r) => total + toMoney(r.amount), 0));

const reject = (message: string): never => {
  throw new BadRequestException(message);
};

/**
 * Luật chọn khoản của một phiếu (hàm thuần, chưa xét số còn nợ). Không dòng nào chọn khoản thì bỏ qua,
 * nên nơi gọi cũ (tự chia) không bị ảnh hưởng.
 */
export function assertVoucherDebtLines(input: {
  voucherType: 'RECEIPT' | 'PAYMENT';
  paymentContent?: string | null;
  amount: number | string;
  otherNote?: string | null;
  splits: SplitWithLines[];
}): void {
  const picked = input.splits.filter((s) => s.debtLines?.length);
  const others = input.splits.filter((s) => toMoney(s.otherAmount ?? 0) > 0);
  if (!picked.length && !others.length) return;
  if (others.length) assertCaseOthers(others, input);
  const lines = picked.flatMap((s) => s.debtLines ?? []);

  for (const split of picked) {
    const own = split.debtLines ?? [];
    if (new Set(own.map(debtLineKey)).size !== own.length)
      reject('Mỗi khoản nợ chỉ được chọn một lần trong một phiếu dịch vụ');
    if (sum(own) !== toMoney(split.amount))
      reject('Tổng các khoản đã chọn phải bằng số tiền của phiếu dịch vụ');
  }

  const isReceipt = input.voucherType === 'RECEIPT';
  if (picked.length) assertDirection(lines, isReceipt);
  if (picked.length && !isReceipt)
    assertPaymentContent(lines, input.paymentContent);

  const allocated = sum(input.splits) + toMoney(sumOther(input.splits));
  if (
    toMoney(input.amount) > toMoney(allocated) &&
    !(input.otherNote ?? '').trim()
  )
    reject('Phần tiền Khác phải có lý do');
}

const sumOther = (splits: SplitWithLines[]): number =>
  splits.reduce((total, s) => total + toMoney(s.otherAmount ?? 0), 0);

/** Tiền khác của từng phiếu DV: có lý do, và nội dung chi phải là loại có trừ nợ (loại khác nhập thẳng số tiền). */
function assertCaseOthers(
  others: SplitWithLines[],
  voucher: { voucherType: string; paymentContent?: string | null },
): void {
  if (others.some((s) => !(s.otherNote ?? '').trim()))
    reject('Khoản Khác của phiếu dịch vụ phải có lý do');
  if (
    voucher.voucherType === 'PAYMENT' &&
    !allowsCaseOther(voucher.paymentContent)
  )
    reject(
      `Nội dung "${voucher.paymentContent}" nhập thẳng số tiền của phiếu dịch vụ, không dùng khoản Khác`,
    );
}

/** Nội dung chi được kèm tiền khác của phiếu DV: nội dung có trừ nợ và hoa hồng 6.1, 6.2. */
export function allowsCaseOther(paymentContent?: string | null): boolean {
  const content = paymentContent?.trim();
  return (
    Object.values(COMMISSION_CONTENT).includes(content ?? '') ||
    isDebtOffsetPayment({
      voucherType: 'PAYMENT',
      paymentStatus: 'PAID',
      paymentContent: content,
    })
  );
}

function assertDirection(lines: VoucherDebtLine[], isReceipt: boolean): void {
  if (lines.some((l) => RECEIPT_TYPES.includes(l.partyType) !== isReceipt))
    reject(
      isReceipt
        ? 'Phiếu thu chỉ chọn được khoản phải thu'
        : 'Phiếu chi chỉ chọn được khoản phải trả',
    );
}

/** Hoa hồng đi phiếu riêng theo từng loại (6.1, 6.2); khoản NCC đi với nội dung có trừ công nợ. */
function assertPaymentContent(
  lines: VoucherDebtLine[],
  paymentContent?: string | null,
): void {
  const types = new Set(lines.map((l) => l.partyType));
  const commissions = [...types].filter((t) => COMMISSION_CONTENT[t]);
  if (commissions.length && types.size > 1)
    reject('Hoa hồng phải lập phiếu chi riêng, mỗi loại một phiếu');
  const content = paymentContent?.trim();
  if (commissions.length) {
    const expected = COMMISSION_CONTENT[commissions[0]];
    if (content !== expected)
      reject(`Khoản hoa hồng này phải chọn nội dung "${expected}"`);
    return;
  }
  const offsets = isDebtOffsetPayment({
    voucherType: 'PAYMENT',
    paymentStatus: 'PAID',
    paymentContent: content,
  });
  if (!offsets) reject(`Nội dung "${content}" không trừ công nợ nhà cung cấp`);
}

/**
 * Khoản đã chọn phải còn trong công nợ. Vượt số còn nợ chỉ khi người dùng đã đồng ý (`acceptOver`), để hai
 * người cùng thu một khoản không ghi dư mà không ai biết; hoa hồng thì không bao giờ vượt.
 */
export function assertDebtLineBalances(
  lines: VoucherDebtLine[],
  debts: DebtCandidate[],
): void {
  const byKey = new Map(debts.map((d) => [debtLineKey(d), d]));
  for (const line of lines) {
    const debt = byKey.get(debtLineKey(line));
    if (!debt) {
      reject(
        'Khoản đã chọn không còn trong công nợ của phiếu dịch vụ, hãy tải lại',
      );
      continue;
    }
    if (toMoney(line.amount) <= toMoney(debt.balance)) continue;
    const over = `Số tiền ${toMoney(line.amount)} vượt số còn nợ ${toMoney(debt.balance)}`;
    if (COMMISSION_CONTENT[line.partyType])
      reject(`${over}. Hoa hồng không được chi quá số còn nợ.`);
    if (!line.acceptOver)
      reject(
        `${over}. Kiểm lại số còn nợ rồi lưu lần nữa nếu vẫn muốn ghi dư.`,
      );
  }
}

/**
 * Chia tiền theo đúng khoản đã chọn. Lúc áp thật (phiếu chi chuyển Đã chi) khoản có thể còn ít hơn lúc
 * chọn: vẫn trừ vào khoản đó, đánh dấu dư. Khoản không còn thì phần tiền của nó tự chia như cũ.
 */
export function planPickedAllocation(input: {
  voucherType: 'RECEIPT' | 'PAYMENT';
  payerType: string;
  lines: VoucherDebtLine[];
  candidates: DebtCandidate[];
}): PlannedAllocation[] {
  const byKey = new Map(input.candidates.map((c) => [debtLineKey(c), c]));
  const plan = new Map<string, PlannedAllocation>();
  let missing = 0;
  for (const line of input.lines) {
    const debt = byKey.get(debtLineKey(line));
    if (!debt) {
      missing = toMoney(missing + line.amount);
      continue;
    }
    plan.set(debt.id, {
      debtId: debt.id,
      amount: toMoney(line.amount),
      allowOverpay: toMoney(line.amount) > toMoney(debt.balance),
    });
  }
  if (missing <= 0) return [...plan.values()];

  const rest = planVoucherAllocation({
    voucherType: input.voucherType,
    payerType: input.payerType,
    amount: missing,
    candidates: input.candidates.map((c) => ({
      ...c,
      balance: toMoney(c.balance - (plan.get(c.id)?.amount ?? 0)),
    })),
  });
  for (const item of rest) {
    const hit = plan.get(item.debtId);
    plan.set(item.debtId, {
      debtId: item.debtId,
      amount: toMoney(item.amount + (hit?.amount ?? 0)),
      allowOverpay: item.allowOverpay || (hit?.allowOverpay ?? false),
    });
  }
  return [...plan.values()];
}
