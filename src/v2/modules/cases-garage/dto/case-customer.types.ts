import type { CustomerDebtSummary } from '../helpers/case-customer-debt.helper';
import type { CaseListResponse } from './case-list.types';

export interface CaseCustomerCasesResponse extends CaseListResponse {
  extraData: {
    customer: {
      accountKey: string;
      /** null khi phiếu không có mã khách; khi đó bảng chỉ gồm chính phiếu đang mở. */
      code: string | null;
      name: string | null;
      /** Mọi phiếu của khách, không phụ thuộc bộ lọc bảng. */
      caseCount: number;
    };
    debt: CustomerDebtSummary;
  };
}
