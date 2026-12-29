import type { PaginationMeta } from '@/common/utils/paginated-result';
import type { DebtExcessKind } from '../helpers/ledger-excess.helper';

/** Một phiếu có thu/chi vượt; số tiền chỉ gồm các dòng nợ đang vượt. */
export interface DebtExcessCaseItem {
  id: string;
  caseId: string | null;
  caseCode: string;
  licensePlate: string;
  customerName: string;
  /** Đối tượng của các dòng vượt (khách, bảo hiểm, NCC). */
  partyNames: string;
  dueBaseDate: string | null;
  totalAmount: number;
  paidAmount: number;
  excessAmount: number;
}

export interface DebtExcessSummary {
  kind: DebtExcessKind;
  totalAmount: number;
  paidAmount: number;
  excessAmount: number;
  caseCount: number;
}

export interface DebtExcessCasesResponse {
  items: DebtExcessCaseItem[];
  pagination: PaginationMeta;
  extraData: { summary: DebtExcessSummary };
}
