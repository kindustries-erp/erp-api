import type { PaginationMeta } from '@/common/utils/paginated-result';
import type { SummaryMetric } from '@/common/utils/table-query';
import type { CaseResponse } from './case-response.types';

/**
 * Một dòng danh sách/chi tiết vụ việc (nguồn `cases_garage`). Là `CaseResponse` cộng các số liệu
 * dẫn xuất từ cấn trừ, hóa đơn liên kết và lãi gộp. Không có `raw_data`; số tiền là number.
 */
export interface CaseListItem extends Omit<CaseResponse, 'services'> {
  category: { id: string; code: string | null; name: string | null } | null;
  /** Biên lợi nhuận (%), null khi chưa có doanh thu. */
  margin: number | null;
  /** HH chung KGara (`TienFeedback`) của phiếu hoàn thành; đã cộng vào chi phí. */
  generalCommissionAmount: number;
  /** HH chung chưa biết khách hay bảo hiểm chịu: KH + BH + khoản này = tổng phải thu. */
  unassignedCommissionAmount: number;
  /** Số phải trả: chi phí trừ HH chung (tạm không vào công nợ); null khi chưa ghi nhận chi phí. */
  payableAmount: number | null;
  /** HH môi giới, giám định viên đã trả mà cấn trừ PAYMENT không chứa; đã nằm trong `paidOutAmount`. */
  commissionPaidAmount: number;
  /** Chi vượt phần NCC: tiền chi thường quá phần NCC của phiếu đã tách hoa hồng; không tính đã chi. */
  supplierExcessAmount: number;
  /** Tổng đã chi: cấn trừ PAYMENT cộng `commissionPaidAmount` trừ `supplierExcessAmount`. */
  paidOutAmount: number;
  /** Còn phải trả và chi dư; null khi chưa ghi nhận chi phí (phiếu chưa hoàn thành). */
  remainingPayable: number | null;
  overPaidAmount: number | null;
  /** Đã thu vượt tổng phải thu. */
  overCollectedAmount: number;
  /** Số ngày từ ngày hoàn thành (giờ Việt Nam); null khi chưa hoàn thành hoặc không còn phải thu. */
  agingDays: number | null;
  /** Mã cảnh báo đã lưu và cảnh báo tính lúc đọc. */
  dataWarnings: string[];
  /** Thuế GTGT và phải thu khách hàng/bảo hiểm; null khi chưa có dữ liệu báo giá. */
  vatAmount: number | null;
  customerReceivableAmount: number | null;
  insurerReceivableAmount: number | null;
  /** Đã thu từng bên (phiếu NATIVE theo sổ nợ V2, phiếu KGara theo bên trả trên cấn trừ). */
  customerPaidAmount: number;
  insurerPaidAmount: number;
  /** Còn thu từng bên; null khi chưa hoàn thành hoặc bên đó chưa có số phải thu. */
  customerOutstandingAmount: number | null;
  insurerOutstandingAmount: number | null;
  /** Tên chi nhánh ERP theo `branchId`; null khi chưa liên kết chi nhánh. */
  branchName: string | null;
  linkedInvoiceCount: number;
  linkedInvoiceOutCount: number;
  linkedInvoiceInCount: number;
  linkedInvoiceNumbers: string[];
  /** Phiếu OJ: đã gắn hóa đơn đầu ra còn hiệu lực hay chưa. `null` khi không phải OJ. */
  ojHasInvoice: boolean | null;
}

export interface CaseListResponse {
  items: CaseListItem[];
  pagination: PaginationMeta;
  summaries: Record<string, SummaryMetric | null>;
}
