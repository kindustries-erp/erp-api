import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

export interface AvailableRbacResource {
  resource: string;
  label: string;
  /** Action bổ sung ngoài CRUD mà resource này hỗ trợ (ví dụ approve/reject). */
  actions?: string[];
}

const APPROVAL_ACTIONS = [ErpAction.APPROVE, ErpAction.REJECT];

/**
 * Danh sách resource RBAC hiển thị cho UI gán quyền, xếp theo phân hệ. Dữ liệu tĩnh (không tính ngưỡng kích thước).
 * `loans` cố ý không có ở đây; `custom_fields` chỉ dùng action `manage` nên ma trận không gán được.
 */
export const AVAILABLE_RBAC_RESOURCES: AvailableRbacResource[] = [
  { resource: ErpResource.SUPER_ADMIN, label: 'Mọi tài nguyên (toàn quyền)' },
  { resource: ErpResource.DASHBOARD, label: 'Tổng quan hệ thống' },
  { resource: ErpResource.SALES_ORDERS, label: 'Đơn bán hàng' },
  { resource: ErpResource.SALES_REPORTS, label: 'Báo cáo bán hàng' },
  {
    resource: ErpResource.BUSINESS_PARTNERS,
    label: 'Khách hàng và nhà cung cấp',
  },
  { resource: ErpResource.PURCHASE_REQUESTS, label: 'Yêu cầu mua hàng' },
  { resource: ErpResource.PURCHASE_ORDERS, label: 'Đơn mua hàng' },
  {
    resource: ErpResource.PROCUREMENT_REQUESTS,
    label: 'Đề nghị mua chung',
    actions: APPROVAL_ACTIONS,
  },
  {
    resource: ErpResource.PROCUREMENT_ORDERS,
    label: 'Đơn mua chung',
    actions: APPROVAL_ACTIONS,
  },
  { resource: ErpResource.PURCHASING_REPORTS, label: 'Báo cáo mua hàng' },
  { resource: ErpResource.INVENTORY_ITEMS, label: 'Hàng hóa, tồn kho' },
  { resource: ErpResource.INVENTORY_VOUCHERS, label: 'Chứng từ kho' },
  { resource: ErpResource.GOODS_RECEIPTS, label: 'Phiếu nhập kho' },
  { resource: ErpResource.GOODS_ISSUES, label: 'Phiếu xuất kho' },
  { resource: ErpResource.INVENTORY_ADJUSTMENTS, label: 'Điều chỉnh kho' },
  { resource: ErpResource.BOM, label: 'Định mức sản xuất (BOM)' },
  { resource: ErpResource.PRODUCTION, label: 'Lệnh sản xuất' },
  { resource: ErpResource.INVOICES, label: 'Hóa đơn' },
  {
    resource: ErpResource.INVOICE_DEBTS,
    label: 'Công nợ khách hàng và nhà cung cấp',
  },
  {
    resource: ErpResource.BANK_STATEMENTS,
    label: 'Sao kê và tài khoản ngân hàng',
  },
  { resource: ErpResource.CASH_STATEMENTS, label: 'Sổ quỹ tiền mặt' },
  {
    resource: ErpResource.JOURNAL_ENTRIES,
    label: 'Nhật ký chung và báo cáo tài chính',
    actions: APPROVAL_ACTIONS,
  },
  {
    resource: ErpResource.FIXED_ASSETS,
    label: 'Tài sản cố định và công cụ dụng cụ',
    actions: [ErpAction.APPROVE],
  },
  { resource: ErpResource.ACCOUNTING_CONFIGS, label: 'Cấu hình kế toán' },
  { resource: ErpResource.GARAGE, label: 'Hoạt động garage' },
  {
    resource: ErpResource.GARAGE_WORKSHOP,
    label: 'Tiến độ xưởng (công đoạn, nhật ký, người làm)',
  },
  {
    resource: ErpResource.GARAGE_VEHICLE_RECEPTIONS,
    label: 'Phiếu tiếp nhận và bàn giao xe',
  },
  {
    resource: ErpResource.GARAGE_VEHICLE_CHECK_TEMPLATES,
    label: 'Cấu hình phiếu tiếp nhận xe',
  },
  { resource: ErpResource.GARAGE_CUSTOMERS, label: 'Khách hàng garage' },
  {
    resource: ErpResource.GARAGE_CUSTOMER_CARE,
    label: 'Chăm sóc khách garage',
  },
  { resource: ErpResource.GARAGE_DEBTS, label: 'Công nợ garage' },
  { resource: ErpResource.GARAGE_CASHFLOW, label: 'Thu chi garage' },
  {
    resource: ErpResource.GARAGE_PROCUREMENT_REQUESTS,
    label: 'Đề nghị mua hàng garage',
    actions: APPROVAL_ACTIONS,
  },
  {
    resource: ErpResource.GARAGE_PROCUREMENT_ORDERS,
    label: 'Đơn mua hàng garage',
    actions: APPROVAL_ACTIONS,
  },
  {
    resource: ErpResource.GARAGE_GOODS_RECEIPTS,
    label: 'Nhập kho garage (phiếu cũ)',
  },
  {
    resource: ErpResource.GARAGE_STOCK_RECEIPTS,
    label: 'Phiếu nhập kho garage',
  },
  { resource: ErpResource.GARAGE_STOCK_ISSUES, label: 'Phiếu xuất kho garage' },
  {
    resource: ErpResource.GARAGE_STOCK_ADJUSTMENTS,
    label: 'Điều chỉnh kho garage',
  },
  {
    resource: ErpResource.GARAGE_STOCK_TRANSFERS,
    label: 'Điều chuyển kho garage',
  },
  { resource: ErpResource.GARAGE_WAREHOUSES, label: 'Danh mục kho garage' },
  {
    resource: ErpResource.GARAGE_STOCK_VOUCHERS,
    label: 'Chứng từ kho garage (danh sách gộp)',
  },
  {
    resource: ErpResource.GARAGE_STOCK_LEDGER,
    label: 'Tồn kho garage (số dư và thẻ kho)',
  },
  { resource: ErpResource.GARAGE_INVOICE_STOCK, label: 'Kho hóa đơn garage' },
  { resource: ErpResource.GARAGE_ITEMS, label: 'Danh mục hàng garage' },
  {
    resource: ErpResource.AI_HUB_GARAGE,
    label: 'Trợ lý AI đọc hóa đơn garage',
  },
  { resource: ErpResource.VINFAST, label: 'Phụ tùng VinFast' },
  { resource: ErpResource.VEHICLES, label: 'Xe' },
  { resource: ErpResource.EMPLOYEES, label: 'Nhân viên' },
  {
    resource: ErpResource.ATTENDANCE,
    label: 'Chấm công',
    actions: [ErpAction.APPROVE],
  },
  {
    resource: ErpResource.PAYROLL,
    label: 'Tính lương',
    actions: [ErpAction.APPROVE],
  },
  { resource: ErpResource.SOCIAL_INSURANCE, label: 'Bảo hiểm xã hội' },
  { resource: ErpResource.ATTACHMENTS, label: 'Tệp đính kèm' },
  { resource: ErpResource.CALENDAR_EVENTS, label: 'Lịch chung' },
  { resource: ErpResource.COMPANY_PROFILE, label: 'Hồ sơ công ty' },
  { resource: ErpResource.SYS_TAGS, label: 'Thẻ' },
  { resource: ErpResource.ACTIVITY_LOGS, label: 'Nhật ký hoạt động' },
  { resource: ErpResource.ADMIN_USERS, label: 'Người dùng và phân quyền' },
  { resource: ErpResource.EMAIL_INGEST, label: 'Hộp thư hệ thống' },
  {
    resource: ErpResource.AI_HUB_GATEWAY,
    label: 'AI Hub: nhật ký dùng và kiểm tra cổng',
  },
];
