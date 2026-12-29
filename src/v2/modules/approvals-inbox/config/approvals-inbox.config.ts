import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import type { SqlApprovalInboxSourceConfig } from '../sources/sql-approval-inbox.source';

/** Loại chứng từ có trong hộp duyệt. Thêm loại: thêm một giá trị và một khai báo bên dưới. */
export enum ApprovalInboxDocType {
  GARAGE_PROCUREMENT_REQUEST = 'GARAGE_PROCUREMENT_REQUEST',
  GARAGE_PROCUREMENT_ORDER = 'GARAGE_PROCUREMENT_ORDER',
  JOURNAL_ENTRY = 'JOURNAL_ENTRY',
  GARAGE_CASHFLOW_VOUCHER = 'GARAGE_CASHFLOW_VOUCHER',
}

/** Mỗi nguồn chỉ lấy tối đa chừng này dòng mới nhất để trộn; số đếm vẫn tính đủ. */
export const APPROVAL_INBOX_SOURCE_LIMIT = 200;

/**
 * Đề nghị mua Garage: chỉ định người duyệt, cấm tự duyệt. Danh sách gốc không lọc
 * theo chi nhánh đang chọn ở shell nên hộp duyệt cũng không lọc.
 */
export const GARAGE_PROCUREMENT_REQUEST_SOURCE: SqlApprovalInboxSourceConfig = {
  docType: ApprovalInboxDocType.GARAGE_PROCUREMENT_REQUEST,
  permissions: [
    {
      resource: ErpResource.GARAGE_PROCUREMENT_REQUESTS,
      action: ErpAction.APPROVE,
    },
  ],
  table: 'proc_requests_garage',
  pendingStatus: 'PENDING_APPROVAL',
  docNo: 'h.request_no',
  summary: 'h.title',
  amount: 'h.estimated_total',
  requesterId: 'COALESCE(h.submitted_by, h.created_by)',
  requesterName: 'NULL',
  branchId: 'h.branch_id',
  branchName: 'h.branch_name',
  submittedAt: 'COALESCE(h.submitted_at, h.created_at)',
  approverColumn: 'approver_id',
  creatorColumn: 'created_by',
  branchMode: 'none',
};

/** Đơn mua Garage: cùng luật với đề nghị mua. Chỉ có dòng khi khóa duyệt của loại này bật. */
export const GARAGE_PROCUREMENT_ORDER_SOURCE: SqlApprovalInboxSourceConfig = {
  docType: ApprovalInboxDocType.GARAGE_PROCUREMENT_ORDER,
  permissions: [
    {
      resource: ErpResource.GARAGE_PROCUREMENT_ORDERS,
      action: ErpAction.APPROVE,
    },
  ],
  table: 'proc_orders_garage',
  pendingStatus: 'PENDING_APPROVAL',
  docNo: 'h.order_no',
  summary: 'h.supplier_name',
  amount: 'h.total_amount',
  requesterId: 'COALESCE(h.submitted_by, h.created_by)',
  requesterName: 'NULL',
  branchId: 'h.branch_id',
  branchName: 'h.branch_name',
  submittedAt: 'COALESCE(h.submitted_at, h.created_at)',
  approverColumn: 'approver_id',
  creatorColumn: 'created_by',
  branchMode: 'none',
};

/**
 * Bút toán chờ duyệt: không chỉ định người duyệt và không cấm tự duyệt, ai có quyền
 * duyệt đều thấy. Lọc chi nhánh như Nhật ký chung: bút toán chưa gắn chi nhánh hiện ở mọi nơi.
 */
export const JOURNAL_ENTRY_SOURCE: SqlApprovalInboxSourceConfig = {
  docType: ApprovalInboxDocType.JOURNAL_ENTRY,
  permissions: [
    { resource: ErpResource.JOURNAL_ENTRIES, action: ErpAction.APPROVE },
  ],
  table: 'journal_entries_finance',
  pendingStatus: 'PENDING',
  joins:
    'LEFT JOIN branches_management b ON cardinality(h.branch_ids) = 1 ' +
    'AND b.id = h.branch_ids[1] AND b.is_deleted = false',
  docNo: 'COALESCE(h.entry_no, h.reference)',
  summary: 'COALESCE(h.description, h.subject_name)',
  amount: 'h.total_amount',
  requesterId: 'h.created_by',
  requesterName: 'NULL',
  branchId: 'CASE WHEN cardinality(h.branch_ids) = 1 THEN h.branch_ids[1] END',
  branchName: 'b.name',
  submittedAt: 'h.created_at',
  branchMode: 'array',
};

/**
 * Phiếu thu chi Garage ở trạng thái Chờ (`PENDING`); phiếu Dự chi (`EXPECTED`) không tính.
 * Duyệt bằng quyền UPDATE của `garage_cashflow` (loại này chưa có quyền APPROVE riêng).
 * `created_by` là chuỗi tên hoặc email, không phải id người dùng.
 */
export const GARAGE_CASHFLOW_VOUCHER_SOURCE: SqlApprovalInboxSourceConfig = {
  docType: ApprovalInboxDocType.GARAGE_CASHFLOW_VOUCHER,
  permissions: [
    { resource: ErpResource.GARAGE_CASHFLOW, action: ErpAction.UPDATE },
  ],
  table: 'cashflow_vouchers_garage',
  pendingStatus: 'PENDING',
  joins:
    'LEFT JOIN branches_management b ON b.id = h.branch_id AND b.is_deleted = false',
  docNo: 'h.voucher_code',
  summary: 'COALESCE(h.payment_content, h.note, h.partner_name)',
  amount: 'h.amount',
  requesterId: 'NULL',
  requesterName: 'h.created_by',
  branchId: 'h.branch_id',
  branchName: 'b.name',
  submittedAt: 'h.created_at',
  branchMode: 'column',
};

/** Thứ tự cũng là thứ tự tab trên web. */
export const APPROVAL_INBOX_SOURCES: readonly SqlApprovalInboxSourceConfig[] = [
  GARAGE_PROCUREMENT_REQUEST_SOURCE,
  GARAGE_PROCUREMENT_ORDER_SOURCE,
  JOURNAL_ENTRY_SOURCE,
  GARAGE_CASHFLOW_VOUCHER_SOURCE,
];
