import type { DebtGroupBy } from '../helpers/debt-group.sql';
import type { DebtInvoiceCoverageStatus } from '../helpers/debt-invoice-coverage.sql';

/** Cột tiền chung (number, làm tròn 2 chữ số). Theo bên (tổng, đã thu/trả, còn nợ): khách, bảo hiểm (phải thu); NCC, hoa hồng (phải trả). */
export interface DebtAmounts {
  caseCount: number;
  totalAmount: number;
  paidAmount: number;
  balanceAmount: number;
  customerTotal: number;
  customerPaid: number;
  customerBalance: number;
  insurerTotal: number;
  insurerPaid: number;
  insurerBalance: number;
  supplierTotal: number;
  supplierPaid: number;
  supplierBalance: number;
  commissionTotal: number;
  commissionPaid: number;
  commissionBalance: number;
  latestDate: string | null;
  oldestDate: string | null;
  maxAgingDays: number;
  aging0_30: number;
  aging31_60: number;
  aging61_90: number;
  agingOver90: number;
  /** Số tiền cần có hóa đơn, đã có và còn thiếu. `null` khi người gọi không có `INVOICES:READ`. */
  invoiceRequired: number | null;
  invoicedAmount: number | null;
  invoiceMissing: number | null;
  invoiceStatus: DebtInvoiceCoverageStatus | null;
}

/** Một dòng công nợ đã gộp. `groupKey` dùng để mở chi tiết (`.../cases?groupBy=&groupKey=`). */
export interface DebtGroupRow extends DebtAmounts {
  groupBy: DebtGroupBy;
  groupKey: string;
  groupLabel: string;
  licensePlates: string[];
  chassisNumbers: string;
  vehicleBrandNames: string;
  vehicleModelNames: string;
  customerNames: string;
  customerCodes: string;
  partyNames: string;
  accountKey: string;
  branchExternalId: string | null;
}

/** Một phiếu trong nhóm. */
export interface DebtGroupCaseRow extends DebtAmounts {
  caseId: string | null;
  caseCode: string;
  statusName: string;
  licensePlate: string;
  customerName: string;
  partyNames: string;
}

/** Một dòng bảng phụ: theo đối tượng (khi gộp theo xe) hoặc theo xe. */
export interface DebtGroupBreakdownRow extends DebtAmounts {
  groupBy: DebtGroupBy;
  groupKey: string;
  groupLabel: string;
  partyType: string;
}
