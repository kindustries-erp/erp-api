import type {
  DebtInvoiceKind,
  DebtForInvoice,
} from '@/v2/modules/debt-invoices-garage/rules/debt-invoices.rules';
import {
  AMOUNT_TOLERANCE,
  debtInvoiceKind,
} from '@/v2/modules/debt-invoices-garage/rules/debt-invoices.rules';
import {
  PAYMENT_CONTENT_ASSESSOR_COMMISSION,
  PAYMENT_CONTENT_BROKER_COMMISSION,
} from '@/v2/modules/cashflow-garage/rules/cashflow-payment.rules';

export type SettlementTodo = 'PAY' | 'STATEMENT' | 'INVOICE' | 'NETTING';
export type SettlementAction = 'PAY' | 'COMPLETE';

/** Hình thức tiền mặt không cần dòng sao kê ngân hàng. */
export const CASH_METHOD = 'Tiền mặt';
export const BANK_METHOD = 'Chuyển khoản';

export const isCashMethod = (method?: string | null): boolean =>
  !!method && method.trim().startsWith(CASH_METHOD);

export interface SettlementLineInput {
  kind: DebtInvoiceKind;
  active: boolean;
  outstanding: number;
  vouchers: { needsStatement: boolean }[];
  /** Còn thiếu hóa đơn và cấn được vào khoản. */
  needsInvoice: boolean;
  /** Sao kê và hóa đơn đã có nhưng chưa cấn với nhau. */
  needsNetting: boolean;
}

/** Việc còn thiếu của một khoản và nút duy nhất hiện ra. Vật tư kho theo dõi ở đơn mua nên không có việc. */
export function settlementTodo(input: SettlementLineInput): {
  todo: SettlementTodo[];
  action: SettlementAction | null;
} {
  if (input.kind === 'STOCK' || !input.active)
    return { todo: [], action: null };
  const todo: SettlementTodo[] = [];
  if (input.outstanding > AMOUNT_TOLERANCE) todo.push('PAY');
  if (input.vouchers.some((v) => v.needsStatement)) todo.push('STATEMENT');
  if (input.needsInvoice) todo.push('INVOICE');
  if (input.needsNetting) todo.push('NETTING');
  const [first] = todo;
  return { todo, action: !first ? null : first === 'PAY' ? 'PAY' : 'COMPLETE' };
}

const CONTENT: Record<string, string> = {
  CUSTOMER: '1. KH thanh toán',
  INSURER: '3. BH thanh toán',
  SUPPLIER: '9. Phụ tùng / vật tư',
  COMMISSION_BROKER: PAYMENT_CONTENT_BROKER_COMMISSION,
  COMMISSION_ASSESSOR: PAYMENT_CONTENT_ASSESSOR_COMMISSION,
};

/** Nội dung thu chi của phiếu lập cho một khoản, đúng danh mục để phiếu trừ được khoản đó. */
export const settlementContent = (partyType: string): string | null =>
  CONTENT[partyType] ?? null;

const money = (value: number) => `${value.toLocaleString('vi-VN')} đ`;

/** Lý do không lập được phiếu thu chi cho khoản; `null` là lập được. */
export function paymentBlockedReason(
  debt: Pick<DebtForInvoice, 'partyType' | 'partyKey' | 'active'> & {
    outstanding: number;
  },
  amount: number,
): string | null {
  if (debtInvoiceKind(debt) === 'STOCK') {
    return 'Vật tư xuất kho thanh toán ở đơn mua, không chi ở đây';
  }
  if (!debt.active) return 'Khoản này không còn hiệu lực, hãy tải lại phiếu';
  if (!settlementContent(debt.partyType)) {
    return 'Khoản này chưa lập được phiếu thu chi ở đây';
  }
  if (amount > debt.outstanding) {
    return `Khoản này chỉ còn nợ ${money(Math.max(0, debt.outstanding))}`;
  }
  return null;
}

/** Dòng tiền dùng để trả một khoản nợ của phiếu dịch vụ. */
export interface SettlementStatement {
  code: string;
  isInternal: boolean;
  /** Phiếu thu chi chỉ gắn dòng này ở dữ liệu V1 cũ. */
  legacyVoucherCode: string | null;
}

/** Chuyển vốn nội bộ, hoặc dòng đã có phiếu ở dữ liệu V1: dùng tiếp thì một khoản tiền bị ghi hai lần. */
export function statementBlockedReason(
  line: SettlementStatement,
): string | null {
  if (line.isInternal) {
    return `Dòng ${line.code} là chuyển vốn nội bộ, không dùng để thanh toán`;
  }
  return line.legacyVoucherCode
    ? `Dòng ${line.code} đã có phiếu ${line.legacyVoucherCode} ở dữ liệu cũ. Hãy gắn sao kê vào phiếu đó`
    : null;
}
