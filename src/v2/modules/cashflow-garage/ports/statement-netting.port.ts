import type { FlowCommandMeta, FlowContext } from '@/v2/core/flows/base';
import type { DebtFlowEvent } from '@/v2/core/flows/debts';
import type { NetoffFlowEvent } from '@/v2/core/flows/netoff';
import type { CashflowVoucherType } from '@/v2/core/data/cashflow-vouchers';

/**
 * Cổng cấn sao kê với hóa đơn theo khoản nợ garage. `case-settlement-process-garage` cài đặt; module này không
 * import module process được nên tìm lười qua `StatementNettingGate`.
 */
export const STATEMENT_NETTING = 'GARAGE_STATEMENT_NETTING';

/** Sự kiện của một lệnh thu chi garage: của phiếu, và của phần cấn đi theo. */
export type GarageFlowEvent = DebtFlowEvent | NetoffFlowEvent;

/** Chứng từ một lệnh sẽ đụng tới, đủ để khóa trước và so tình trạng trước, sau. */
export interface StatementNettingScope {
  /** Loại phiếu sắp lập: khóa dãy số trước mọi thứ khác. */
  series?: CashflowVoucherType[];
  /** Phiếu thu chi có sẵn. */
  voucherIds?: (string | null | undefined)[];
  caseIds?: (string | null | undefined)[];
  debtIds?: (string | null | undefined)[];
  /** Dòng sao kê sắp gắn. */
  lineIds?: (string | null | undefined)[];
  /** Hóa đơn sắp cấn vào khoản: chạy thử không ghi phần này nên phải khai để tính. */
  plannedInvoices?: { debtId: string; invoiceId: string; amount: number }[];
  /** Chi nhánh bắt buộc khi quyền bị giới hạn. */
  strictBranchId?: string;
}

export interface StatementNettingPort {
  /**
   * Bọc thân của một lệnh ngoài cùng, trong transaction của lệnh: khóa chứng từ, chạy `work`, rồi đưa phần sao kê
   * cấn hóa đơn của các khoản bị đổi về đúng. Việc đã làm báo qua `context.issues` mức `warning`.
   */
  around<T>(
    context: FlowContext<NetoffFlowEvent>,
    meta: FlowCommandMeta,
    scope: StatementNettingScope,
    work: () => Promise<T>,
  ): Promise<T>;
  /** Việc sau commit của phần cấn trừ. */
  publish(events: NetoffFlowEvent[]): Promise<void>;
}
