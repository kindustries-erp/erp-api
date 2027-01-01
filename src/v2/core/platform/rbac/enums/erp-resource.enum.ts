export enum ErpResource {
  SUPER_ADMIN = '*',
  ADMIN_USERS = 'admin_users',
  EMPLOYEES = 'employees',
  /** Chấm công; `approve` để chốt và bỏ chốt bảng công của tháng. */
  ATTENDANCE = 'attendance',
  /** Tính lương; quyền xem nhân viên không kéo theo quyền này. `approve` để chốt, bỏ chốt và duyệt mức pháp định. */
  PAYROLL = 'payroll',
  /** Bảng đóng BHXH và đối soát C12; chỉ thấy mức đóng, không thấy lương. */
  SOCIAL_INSURANCE = 'social_insurance',
  BUSINESS_PARTNERS = 'business_partners',
  PURCHASE_ORDERS = 'purchase_orders',
  SALES_ORDERS = 'sales_orders',
  INVENTORY_ITEMS = 'inventory_items',
  INVENTORY_VOUCHERS = 'inventory_vouchers',
  GOODS_RECEIPTS = 'goods_receipts',
  GOODS_ISSUES = 'goods_issues',
  INVENTORY_ADJUSTMENTS = 'inventory_adjustments',
  BOM = 'bom',
  PRODUCTION = 'production',
  ACTIVITY_LOGS = 'activity_logs',
  EMAIL_INGEST = 'email_ingest',
  JOURNAL_ENTRIES = 'journal_entries',
  /** Tài sản cố định và công cụ dụng cụ; `approve` để chốt, bỏ chốt khấu hao và hủy phiếu biến động. */
  FIXED_ASSETS = 'fixed_assets',
  GARAGE = 'garage',
  /** Trang tiến độ xưởng: xem board/nhật ký (`read`), ghi công đoạn và nhật ký (`update`). */
  GARAGE_WORKSHOP = 'garage_workshop',
  GARAGE_DEBTS = 'garage_debts',
  GARAGE_CASHFLOW = 'garage_cashflow',
  ACCOUNTING_CONFIGS = 'accounting_configs',
  INVOICES = 'invoices',
  INVOICE_DEBTS = 'invoice_debts',
  SALES_REPORTS = 'sales_reports',
  PURCHASING_REPORTS = 'purchasing_reports',
  SYS_TAGS = 'sys_tags',
  BANK_STATEMENTS = 'bank_statements',
  CASH_STATEMENTS = 'cash_statements',
  PURCHASE_REQUESTS = 'purchase_requests',
  VEHICLES = 'vehicles',
  VINFAST = 'vinfast',
  DASHBOARD = 'dashboard',
  ATTACHMENTS = 'attachments',
  CUSTOM_FIELDS = 'custom_fields',
  GARAGE_GOODS_RECEIPTS = 'garage_goods_receipts', // api-v2-module:goods-receipts-garage:rbac-resource
  PROCUREMENT_REQUESTS = 'procurement_requests',
  PROCUREMENT_ORDERS = 'procurement_orders',
  GARAGE_PROCUREMENT_REQUESTS = 'garage_procurement_requests',
  GARAGE_PROCUREMENT_ORDERS = 'garage_procurement_orders',
  GARAGE_STOCK_RECEIPTS = 'garage_stock_receipts', // api-v2-module:inventory-movements-garage-receipts:rbac-resource
  GARAGE_STOCK_ISSUES = 'garage_stock_issues', // api-v2-module:inventory-movements-garage-issues:rbac-resource
  GARAGE_STOCK_ADJUSTMENTS = 'garage_stock_adjustments', // api-v2-module:inventory-movements-garage-adjustments:rbac-resource
  GARAGE_STOCK_TRANSFERS = 'garage_stock_transfers', // api-v2-module:inventory-movements-garage-transfers:rbac-resource
  GARAGE_WAREHOUSES = 'garage_warehouses', // api-v2-module:warehouses-garage:rbac-resource
  GARAGE_STOCK_VOUCHERS = 'garage_stock_vouchers', // api-v2-module:inventory-movements-garage-vouchers:rbac-resource
  GARAGE_STOCK_LEDGER = 'garage_stock_ledger', // api-v2-module:inventory-movements-garage-ledger:rbac-resource
  GARAGE_INVOICE_STOCK = 'garage_invoice_stock', // api-v2-module:inventory-movements-garage-invoice-ledger:rbac-resource
  /** @deprecated Chuyển sang nhóm CÁ NHÂN (mặc định mở cho mọi user, không qua RBAC). */
  LOANS = 'loans', // api-v2-module:loans:rbac-resource
  GARAGE_ITEMS = 'garage_items', // api-v2-module:items-garage:rbac-resource
  AI_HUB_GATEWAY = 'ai_hub_gateway', // api-v2-module:ai-hub-gateway:rbac-resource
  AI_HUB_GARAGE = 'ai_hub_garage', // api-v2-module:ai-hub-garage:rbac-resource
  BANKS = 'banks',
  COMPANY_PROFILE = 'company_profile',
  CALENDAR_EVENTS = 'calendar_events',
  /** Phiếu tiếp nhận và bàn giao xe garage. */
  GARAGE_VEHICLE_RECEPTIONS = 'garage_vehicle_receptions',
  /** Setting khối, hạng mục, góc chụp của phiếu tiếp nhận xe. */
  GARAGE_VEHICLE_CHECK_TEMPLATES = 'garage_vehicle_check_templates',
  /** Danh mục khách garage. */
  GARAGE_CUSTOMERS = 'garage_customers',
  /** Chăm sóc khách garage qua Zalo (cài đặt chiến dịch, nhật ký tin, đánh giá, cờ không nhận tin). */
  GARAGE_CUSTOMER_CARE = 'garage_customer_care',
  // plop:api-v2-resources
}
