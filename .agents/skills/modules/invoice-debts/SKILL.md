---
name: invoice-debts
description: Module tri thức Quản lý Báo cáo Công nợ Khách hàng & Nhà cung cấp (Invoice Debts & Aging Analysis) trong ERP (erp-invoices-core). Chứa toàn bộ database queries, DTOs, API endpoints, logic tổng hợp thời gian thực, tuổi nợ (aging), tiến độ thanh toán, phân quyền RBAC và giao diện SpreadsheetPageTemplate / Detail Drawer.
---

# 📦 Module Tri Thức: Công Nợ Theo Đối Tượng (Invoice Debts) - Backend & Frontend

## 1. Tổng quan Nghiệp vụ

> 2026-12-29 (KINDU-6679): bản V2 `/invoice-debts-finance` (sổ cái 131/331) của Garage nằm trong tab "Đối chiếu sổ cái" của trang Thu chi & công nợ (`/cashflow-garage?tab=ledger`); URL riêng vẫn chạy. Đào Trí không đổi.

Module Công Nợ Theo Đối Tượng (`invoice-debts`, hiển thị trên Sidebar tại Menu Nhóm **"Hóa đơn"** > Sub-menu **"Công nợ theo đối tượng"**) là phân hệ thuộc nhóm Kế toán & Dòng tiền, cung cấp khả năng theo dõi, đối soát và phân tích tuổi nợ thời gian thực cho cả hai luồng đối tác:
- **Khách hàng (Phải thu - `CUSTOMER` / Hóa đơn bán ra `OUT`)**: Tổng hợp doanh thu hóa đơn bán ra, số tiền khách hàng đã thanh toán qua cấn trừ sổ quỹ/ngân hàng (`erp_invoice_voucher_netoff`), số dư còn phải thu và tuổi nợ tối đa (`maxAgingDays`).
- **Nhà cung cấp (Phải trả - `SUPPLIER` / Hóa đơn mua vào `IN`)**: Tổng hợp chi phí hóa đơn mua vào, số tiền doanh nghiệp đã thanh toán cho nhà cung cấp, số dư còn phải trả và cảnh báo nợ quá hạn.

### Các đặc điểm nghiệp vụ trọng tâm:
1. **Tổng hợp thời gian thực (Zero-Lag Real-Time Aggregation)**: Không duy trì bảng số dư tĩnh gây lệch số liệu; dữ liệu được tổng hợp trực tiếp từ bảng hóa đơn gốc `erp_invoices` kết hợp `LEFT JOIN` với bảng cấn trừ thanh toán `erp_invoice_voucher_netoff`.
2. **Loại trừ Hóa đơn Bị Thay Thế**: Tự động loại trừ các hóa đơn có `tax_invoice_status = 4` (hóa đơn bị thay thế từ Cổng thuế GDT) để số liệu công nợ không bị tính trùng lặp.
3. **Phân tích Tuổi nợ Động (Aging Buckets)**: Tự động tính số ngày quá hạn `CURRENT_DATE - inv.invoice_date::date` cho các hóa đơn còn số dư (`balanceAmount > 0`). Phân loại thành các tầng: Trong hạn (< 30 ngày), Cảnh báo (30 - 90 ngày), Quá hạn nghiêm trọng (> 90 ngày).
4. **Cấu trúc 2 Cột Tài chính Độc lập (Chuẩn /garage-cases)**:
   - **Tổng phải thu / Tổng phải trả (`paymentProgress`)**: Hiển thị số tiền tổng `money(total)` + thanh Progress Bar tỉ lệ thanh toán bên dưới + Tooltip chi tiết (đã thu/trả, còn nợ, %) + Header Filter 3 trạng thái (Đã thu đủ / Thu một phần / Chưa thu hoặc Đã trả đủ / Trả một phần / Chưa trả).
   - **Còn phải thu / Còn phải trả (`balanceAmount`)**: Hiển thị số dư nợ thực tế `money(balance)` với màu sắc trực quan (`emerald` khi hết nợ, `destructive` khi còn nợ) + Header Filter theo số tiền.
5. **Dòng Tổng phụ & Popover Tỷ lệ Hero (Subtotal Summary)**: Tính toán song song tổng lũy kế trên trang hiện tại và tổng toàn bộ hệ thống (`grandTotalAmount`, `grandTotalPaid`, `grandTotalBalance`, `totalPartners`, `totalInvoiceCount`) cho cả 2 cột tài chính.
6. **Kiến trúc Sub-Services & An toàn Bảo mật**:
   - `InvoiceDebtsService`: Facade mỏng (~140 dòng).
   - `InvoiceDebtsQueryService`: Phụ trách toàn bộ query tổng hợp công nợ và options phân trang/lọc. Biểu thức MST/tên đối tác lấy từ `buildInvoicePartnerSqlParts` (`src/common/utils/invoice-partner-key.util.ts`, dùng chung với đồng bộ đối tác và sao kê); không đổi số liệu khi refactor.
   - **Chưa phân bổ** (`unallocatedAmount`) và **Còn lại sau phân bổ** (`netBalanceAmount` = `balanceAmount − unallocatedAmount`, có thể âm khi trả trước): `invoice-debts-unallocated.helper.ts` cộng phần chưa cấn trừ của các dòng sao kê có `partner_id` theo MST đối tác (`tax_code`), join vào danh sách công nợ theo `taxCode`, gắn một lần cho dòng có tổng HĐ lớn nhất của MST (một MST có thể có nhiều dòng do khác tên; nếu cộng trùng theo dòng thì tổng bị sai). Không đổi cách gom nhóm công nợ. Dòng thu (credit) cho khách hàng (OUT), dòng chi (debit) cho NCC (IN). Endpoint chi tiết: `GET /erp-invoices/debts/:taxCode/unallocated-payments?partner_type=CUSTOMER|SUPPLIER` (`InvoiceDebtsDetailService.getUnallocatedPayments`) trả các dòng sao kê của đối tác còn phần chưa cấn trừ (tối đa 500, mới nhất trước): `id, transDate, referenceNumber, description, note, cashflowPurpose, amount, netOffAmount, unallocatedAmount`. Web: tab "3. Khoản chưa phân bổ" trong drawer chi tiết công nợ (`InvoicePartnerUnallocatedSection`). Tổng cộng: `summary.grandTotalUnallocated` (tổng cột chưa phân bổ trên toàn bộ kết quả đang lọc, đã kiểm tra khớp SQL trực tiếp) và `summary.grandTotalNetBalance` = `grandTotalBalance − grandTotalUnallocated`. Web: ô tổng trong hàng tổng cộng của bảng. Chưa có lũy kế (cumulative) theo trang cho cột này.
   - `InvoiceDebtsDetailService`: Phụ trách chi tiết hóa đơn của từng đối tác (`getPartnerInvoices`), sử dụng parameterized SQL ($1, $2, ...) phòng chống triệt để SQL injection.
   - `InvoiceDebtsExportService`: Phụ trách xuất Excel báo cáo công nợ đồng bộ 2 sheet.

---

## 2. Database Schema & Quan hệ Dữ liệu

```mermaid
erDiagram
    erp_invoices ||--o{ erp_invoice_voucher_netoff : "has netoffs"
    erp_branches ||--o{ erp_invoices : "belongs to branch"
```

### 2.1. Nguồn Dữ liệu Truy vấn
Dữ liệu công nợ được truy vấn trực tiếp từ 2 bảng cốt lõi:
- **`erp_invoices`**: Chứa toàn bộ thông tin định danh bên bán (`seller_tax_code`, `seller_name`, `seller_address`), bên mua (`buyer_tax_code`, `buyer_name`, `buyer_personal_name`, `buyer_cccd`, `buyer_address`), ngày lập (`invoice_date`), tổng tiền (`total_amount`), chiều (`direction = 'IN' | 'OUT'`), chi nhánh (`branch_id`), trạng thái xóa mềm (`is_deleted = false`) và trạng thái thuế (`tax_invoice_status != 4`).
- **`erp_invoice_voucher_netoff`**: Chứa số tiền đã cấn trừ thanh toán qua ngân hàng/sổ quỹ (`net_off_amount`) theo từng `invoice_id`.

### 2.2. Công thức Tổng hợp SQL
```sql
SELECT 
  COALESCE(NULLIF(TRIM(inv.seller_tax_code), ''), 'KHONG_MST') as "taxCode", -- Hoặc buyer_tax_code / buyer_cccd
  MAX(COALESCE(NULLIF(TRIM(inv.seller_name), ''), 'Nhà cung cấp')) as "partnerName",
  MAX(inv.seller_address) as "address",
  COUNT(DISTINCT inv.id) as "invoiceCount",
  SUM(CAST(inv.total_amount AS NUMERIC)) as "totalAmount",
  SUM(COALESCE(netoff.net_off_amount, 0)) as "paidAmount",
  SUM(GREATEST(0, CAST(inv.total_amount AS NUMERIC) - COALESCE(netoff.net_off_amount, 0))) as "balanceAmount",
  MAX(
    CASE 
      WHEN (CAST(inv.total_amount AS NUMERIC) - COALESCE(netoff.net_off_amount, 0)) > 0 
      THEN GREATEST(0, (CURRENT_DATE - inv.invoice_date::date))
      ELSE 0 
    END
  ) as "maxAgingDays",
  TO_CHAR(MAX(inv.invoice_date), 'YYYY-MM-DD') as "latestInvoiceDate",
  MAX(inv.branch_id::text) as "branchId"
FROM erp_invoices inv
LEFT JOIN (
  SELECT invoice_id, SUM(net_off_amount) as net_off_amount
  FROM erp_invoice_voucher_netoff
  GROUP BY invoice_id
) netoff ON netoff.invoice_id = inv.id
WHERE inv.is_deleted = false 
  AND (inv.tax_invoice_status IS NULL OR inv.tax_invoice_status != 4)
  AND inv.direction = :direction
GROUP BY ...
```

---

## 3. Cấu trúc Source Code

### 3.1. Backend (`erp/erp-api`)
```text
erp-api/src/
├── rbac-core/
│   └── enums/
│       └── erp-resource.enum.ts       # Định nghĩa ErpResource.INVOICE_DEBTS = 'invoice_debts'
├── erp-invoices-core/
│   ├── dto/
│   │   └── get-invoice-debts.dto.ts   # GetInvoiceDebtsQueryDto, GetInvoiceDebtColumnOptionsQueryDto
│   ├── controllers/
│   │   └── invoice-debts.controller.ts# REST API endpoints (/api/v1/erp-invoices/debts, /export/excel...)
│   ├── services/
│   │   ├── invoice-debts.service.ts   # FACADE Service (Aggregation, Aging buckets, Excel export orchestration)
│   │   ├── invoice-debts-export-background.service.ts # Background async Excel export worker & 24h R2 cache
│   │   ├── invoice-debts.service.spec.ts # Jest unit test suite (100% PASS)
│   │   └── sub-services/
│   │       ├── invoice-debts-query.service.ts # Query engine tổng hợp công nợ & options
│   │       ├── invoice-debts-detail.service.ts # Query chi tiết hóa đơn đối tác
│   │       ├── invoice-debts-export.service.ts # Orchestrator xuất Excel đồng bộ Sheet 1 & Sheet 2 (< 200 LoC)
│   │       ├── invoice-debts-export-styles.helper.ts # Pure Helper: Columns, Slate-700, Aging colors, Freeze ySplit=4, SUM/SUBTOTAL
│   │       └── invoice-debts-export-styles.helper.spec.ts # Co-located unit test
│   └── erp-invoices-core.module.ts    # Đăng ký Controller & Services (InvoiceDebtsController xếp trước)
```

### 3.2. Frontend (`erp/erp-web`)
```text
erp-web/src/
├── modules/
│   ├── system/
│   │   └── types/rbac.ts              # ErpResource.INVOICE_DEBTS, RBAC_COLLECTIONS, PERMISSION_RESOURCE_GROUPS
│   └── accounting/
│       ├── api/
│       │   └── invoiceDebtsApi.ts     # Axios API client (query, options, partner invoices, stats, export excel)
│       ├── hooks/
│       │   └── useInvoiceDebtsList.ts # React Query list hook với stale cache & isolation
│       ├── components/
│       │   ├── InvoiceDebtsExportDrawer.tsx # Drawer xuất Excel theo kỳ & lịch sử tải file
│       │   └── InvoicePartnerDebtDetailDrawer.tsx # Drawer XL chi tiết công nợ, 4 cột tuổi nợ, KPI, Bar chart, Invoice list
│       └── pages/
│           └── InvoiceDebtsPage.tsx   # Trang SpreadsheetPageTemplate 2 tab, 4 cột tuổi nợ highlight, Header Filter, Subtotal Popover
├── core/
│   ├── locale/
│   │   └── accounting/debts/
│   │       ├── vi.ts                  # Từ điển tiếng Việt 100% (ngắn gọn, không ngoặc đơn)
│   │       └── en.ts                  # Từ điển tiếng Anh 100%
│   └── components/layout/
│       ├── sidebar/components/invoice-nav-group/ # Molecule L2: Nhóm menu Hóa đơn chứa Sub-menu "Công nợ theo đối tượng"
│       └── hooks/useNavItems.tsx      # Command search bar item ("Công nợ theo đối tượng")
└── pages/
    └── InvoiceDebtsPage.tsx           # Page (L5): Đồng bộ URL Query Param (?tab=overview | customers | suppliers)
```

---

## 4. Danh sách API Endpoints & RBAC Contract

Tất cả các endpoint dưới đây được bảo vệ bởi `JwtAuthGuard`, `CoreRbacGuard` và yêu cầu quyền `@RequireAnyPermissions({ resource: ErpResource.INVOICE_DEBTS, action: ErpAction.READ }, { resource: ErpResource.INVOICES, action: ErpAction.READ })`:

| Phương thức | Endpoint | Params / Query | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/erp-invoices/debts` | `partner_type`, `page`, `pageSize`, `search`, `date_from`, `date_to`, `branch_id`, `sortBy`, `sortOrder`, `column_search`, `column_filters` | Lấy danh sách tổng hợp công nợ đối tác nhóm theo Tên & MST (`GROUP BY partnerName, taxCode`), có phân trang, lọc đa chiều và tính Grand Totals |
| `GET` | `/api/v1/erp-invoices/debts/column-options` | `column_key`, `partner_type`, `search`, `page`, `pageSize`, `filters`, `date_from`, `date_to`, `branch_id` | Lấy danh sách options lọc động cho từng cột trên Header Filter |
| `GET` | `/api/v1/erp-invoices/debts/:taxCode/invoices` | `:taxCode`, `partner_type`, `date_from`, `date_to`, `partner_name` | Lấy danh sách chi tiết các hóa đơn phát sinh của một đối tác cụ thể theo MST và Tên |
| `GET` | `/api/v1/erp-invoices/debts/export-excel` | `partner_type`, `date_from`, `date_to`, `search`, `column_search`, `column_filters` | Xuất nhanh file Excel báo cáo công nợ đồng bộ 2 sheet |
| `POST` | `/api/v1/erp-invoices/debts/export-excel/start` | Body: `{ partnerType, period, dateFrom, dateTo }` | Khởi tạo tiến trình xuất Excel nền lưu trữ Cloudflare R2 |
| `GET` | `/api/v1/erp-invoices/debts/export-excel/status/:jobId` | `:jobId` | Kiểm tra trạng thái tiến trình xuất Excel ngầm |
| `GET` | `/api/v1/erp-invoices/debts/export-excel/download/:fileKey` | `:fileKey` | Tải lại file Excel đã tạo trong vòng 24h |
| `GET` | `/api/v1/erp-invoices/debts/export-excel/history` | `partner_type` | Lấy lịch sử 10 file xuất Excel gần nhất |

---

## 5. Logic Nghiệp vụ Trọng tâm

### 5.1. Thứ tự Định tuyến Controller (Router Matching Guard)
Trong NestJS/Express, route wildcard `@Get(':id')` trên `@Controller('erp-invoices')` có thể chiếm quyền của `@Controller('erp-invoices/debts')`. Vì vậy `InvoiceDebtsController` **BẮT BUỘC** phải được khai báo trước `ErpInvoicesCoreController` trong mảng `controllers` của `ErpInvoicesCoreModule`.

### 5.2. Công cụ Tìm kiếm Nâng cao (Header Filter Engine)
Hàm `buildKeywordSqlClause` hỗ trợ cú pháp tìm kiếm chuẩn hóa:
- **Tìm kiếm chính xác**: Cặp dấu ngoặc kép `"<từ_khóa>"` $\to$ `sqlField ILIKE '<từ_khóa>'`.
- **Tìm kiếm nhiều từ khóa**: Dấu chấm phẩy `<kw1>; <kw2>` $\to$ `(sqlField ILIKE '%<kw1>%' OR sqlField ILIKE '%<kw2>%')`.
- **Lọc trống (`__BLANK__`)**: `(sqlField IS NULL OR sqlField = '')`.
- **Lọc có dữ liệu (`__ALL_MATCHING__`)**: `(sqlField IS NOT NULL AND sqlField != '')`.

### 5.3. Drawer Chi Tiết Công Nợ (`InvoicePartnerDebtDetailDrawer`)
- Chuẩn `StandardFormDrawer` layout `2-columns` (`size="xl"`, `collapsibleRightPanel={true}`).
- **Cột phải (Right Panel)**: 2 DrawerSection gồm:
  1. *Thông tin đối tác*: Tên đối tác, MST/CCCD, Phân loại Khách hàng/Nhà cung cấp, Địa chỉ.
  2. *Tổng quan tài chính & KPI công nợ*: 4 thẻ KPI tóm tắt + Phân bổ nợ theo thời hạn (0-30, 31-60, 61-90, >90 ngày).
- **Cột trái (Left Panel / Main Content)**: Thanh điều hướng `PillTabs` 2 sub-tabs:
  - **Tab 1. Danh sách hóa đơn**: `<DataTable variant="spreadsheet">` hiển thị chi tiết các hóa đơn có phân trang client-side (`page`, `pageSize`, options `[10, 20, 50]`), Header Filters đầy đủ, tìm kiếm chính xác/nhiều từ khóa, và dòng tổng phụ Subtotal Popover.
  - **Tab 2. Biến động & Phân tích (Visual Debt Analytics)**:
    - *Hàng 1 (Grid 3:1)*: Biến động hóa đơn theo tháng (`BarChart` Stacked: Đã thu/trả vs Còn nợ) + Cơ cấu phân bổ 4 tầng tuổi nợ (`DonutChart`).
    - *Hàng 2 (Grid 1:1)*: Biểu đồ Luân chuyển & Dòng tiền Tích lũy (`LineChart` với 3 đường: Tổng giá trị HĐ tích lũy, Tiền đã thu/trả tích lũy, Dư nợ còn lại) + Tỷ lệ Hoàn tất Thanh toán / Thu hồi Nợ theo Tháng (`BarChart` cố định 0-100%).

---

## 6. Tích hợp Liên Module

- **`erp-invoices-core`**: Sử dụng dữ liệu hóa đơn gốc và bảng cấn trừ `erp_invoice_voucher_netoff`.
- **`bank-transactions-core`**: Đồng bộ gián tiếp số liệu thanh toán sao kê ngân hàng qua các bản ghi netoff.
- **`rbac-core`**: Tích hợp kiểm soát quyền truy cập tài nguyên `invoice_debts` và `invoices`.
- **`erp-web (SpreadsheetPageTemplate)`**: Cung cấp trải nghiệm bảng tính chuyên nghiệp với phân trang server-side, header filters, và subtotal popovers.

---

## 7. Quy tắc Kiểm thử & Báo cáo Chất lượng

### Unit Test Backend
```bash
cd erp/erp-api
bunx jest src/erp-invoices-core/services/invoice-debts.service.spec.ts --forceExit
```

### TypeScript & Production Build Frontend
```bash
cd erp/erp-web
bun run build
```

## 10. Cấn trừ khoản sao kê/quỹ vào công nợ (Net-off theo đối tác)

- **Endpoint**: `POST /api/v1/erp-invoices/debts/:taxCode/net-off`, quyền `INVOICES:UPDATE`.
- **Body**: `{ partnerType: 'CUSTOMER'|'SUPPLIER', bankTransactionId, allocations: [{ invoiceId, amount }] }`.
- **Service**: `InvoiceDebtsNetOffService` (`services/sub-services/invoice-debts-net-off.service.ts`), facade `InvoiceDebtsService.allocateNetOff`.
- **Ghi dữ liệu**: cùng bảng `erp_invoice_voucher_netoff` (cộng dồn khi cặp hóa đơn-giao dịch đã có link). Không đổi schema.
- **Khóa**: trong transaction, `SELECT ... FOR UPDATE` trên giao dịch trước, sau đó hóa đơn theo `id` tăng dần.
- **Kiểm tra**: giao dịch đúng MST đối tác và đúng chiều (NCC cần giao dịch chi, khách cần giao dịch thu); hóa đơn đúng chiều và đúng MST/CCCD; không phải điều chỉnh giảm (`tax_invoice_status = 3`) hoặc số âm; `status 4` bị loại; số phân bổ ≤ số dư hóa đơn (`total - netoff - adjustment offset`, cùng công thức bảng chi tiết); tổng ≤ số chưa phân bổ của giao dịch. Kiểm tra theo cent.
- **Sau commit**: gán chi nhánh cho hóa đơn chưa có chi nhánh khi giao dịch có đúng một chi nhánh (`InvoiceBranchService.assign`, `onlyIfUnassigned`), làm mới bút toán sao kê (lỗi chỉ ghi log).
- **Web**: drawer V2 `DebtNetOffDrawer` (`src/v2/modules/invoice-debts/drawers/`), mở từ nút "Cấn trừ" ở tab "Khoản chưa phân bổ" trong drawer công nợ đối tác (v1).
- **Spec**: `invoice-debts-net-off.service.spec.ts` (16 case).

## Job nền xuất Excel trên lõi V2 `export-jobs-core`
- Mặc định (cờ `EXPORT_JOBS_V2` bật) InvoiceDebtsExportBackgroundService chạy trên module `export-jobs-invoice-debts` (lõi `src/v2/core/engines/export-jobs`, `AbstractExportJobService` + `ExportJobRunner`). Tắt cờ (`false/0/off/no`) và restart thì quay về cơ chế cũ nằm dưới nhánh delegation trong service nền.
- V2 chỉ quản lý job, tiến độ, tải file; producer, tên file và fingerprint do service cũ truyền vào nên **nội dung xlsx và tên file không đổi**. URL, quyền, SSE, bộ field `ExportProgressEvent` giữ nguyên.
- Khác biệt chủ ý: chuỗi thông báo thống nhất theo runner, job FAILED bị dọn sau TTL, `reused` thống nhất theo runner.
- Spec bảo toàn file: `invoice-debts-export-background.v2.spec.ts`.

## Công nợ V2 theo đối tác (`invoice-debts-finance`, 2026-12-24, KINDU-6134)
- Module `src/v2/modules/invoice-debts-finance`, route `api/v2/invoice-debts-finance`, chỉ đọc. Không dùng lại query V1 trên `erp_invoices`: tính từ `finance_invoices` cộng sổ cấn trừ V2 qua helper `@/v2/core/data/invoices` (`INVOICE_DEBT_AGG_SQL`, `invoiceAmountSql`), cùng quy tắc với danh sách hóa đơn V2 và `partner-debt-analytics`.
- `GET /`: mỗi đối tác một dòng (`id`, `taxCode`, `partnerName`, `invoiceCount`, `totalAmount`, `paidAmount`, `balanceAmount`, `maxAgingDays`, `lastInvoiceDate`). `partner_type=CUSTOMER` (mặc định, hóa đơn `OUT`, đối tác là bên mua) hoặc `SUPPLIER` (hóa đơn `IN`, đối tác là bên bán). Đối tác không có MST gom theo tên, `id` dạng `NAME:<tên>`. Tuổi nợ tính theo ngày Việt Nam, chỉ trên hóa đơn còn nợ. Mặc định xếp còn nợ giảm dần. Lọc thêm `payment_status` = `paid | partial | unpaid`.
- Response list chuẩn v2 `{ items, pagination, summaries }`; `summary_keys` nhận `invoiceCount`, `totalAmount`, `paidAmount`, `balanceAmount`. Lọc cột, sắp xếp, gợi ý dùng helper chung `table-query` trên bảng nguồn là truy vấn con (`PARTNER_DEBTS_SQL` alias `p`); vì không có entity nên đếm bằng `COUNT(*)` thô, không dùng `getCount()`.
- `GET /column-options`: `column`, `search`, `filters`, `partner_type`.
- Quyền: `invoice_debts:read` hoặc `invoices:read`. Controller gắn `@BranchScoped()`, service lọc `branch_ids` theo `@CurrentBranchId()`.
- Chi tiết một đối tác không có route riêng: web gọi `GET api/v2/invoices/partner-debt-analytics` và `GET api/v2/invoices?partner_tax_code=&direction=`.
- Chưa có trong V2: khoản chưa phân bổ, cấn trừ từ trang công nợ, Dashboard, xuất Excel (vẫn ở V1 `erp-invoices/debts`).
- Spec: `invoice-debts-query.service.spec.ts` (8 case). Smoke: `rbac-branch-scope` (4 kiểm tra công nợ V2).
- Web: `erp-web/src/v2/modules/invoice-debts` (`pages/InvoiceDebtsPage.tsx` hai tab Phải thu, Phải trả; `drawers/partner-debt-drawer`), PageKey `invoice-debts-finance`. Trang V1 `/invoice-debts` giữ nguyên.

## Công nợ V2 theo sổ cái 131/331 (2026-12-24, KINDU-6173)
- Số chính của `GET api/v2/invoice-debts-finance` lấy từ dòng bút toán V2: phải thu là tài khoản `131*` (Nợ trừ Có), phải trả là `331*` (Có trừ Nợ). Tính bút toán `PENDING` và `POSTED` chưa xóa; `REJECTED`, `CANCELLED` không tính. Nhờ vậy gồm cả khoản không hóa đơn (Y=0).
- `PARTNER_DEBTS_SQL` = lớp sổ cái (`helpers/ledger-debts.sql.ts`) `FULL JOIN` lớp hóa đơn cũ theo khóa `id`. Khóa: MST; `PARTNER:<id>` khi đối tác không MST; `UNASSIGNED` gom dòng 131/331 chưa có `partner_id`; `NAME:<tên>` chỉ có ở lớp hóa đơn.
- Cột mới: `partnerId`, `ledgerDebit`, `ledgerCredit`, `ledgerBalance`, `ledgerBalanceY1`, `ledgerBalanceY0`, `pendingBalance`, `differenceAmount` (= số dư sổ cái trừ `balanceAmount` theo hóa đơn). Đều lọc, sắp xếp và tổng qua `summary_keys` được. Mặc định xếp `ledgerBalance` giảm dần.
- Tham số `invoice_flag=0|1`: chỉ tính dòng sổ cái có Y tương ứng và chỉ giữ đối tác có dòng khớp; bỏ trống là tất cả. Chi nhánh lọc theo `branch_id` của dòng bút toán (lớp hóa đơn vẫn theo `branch_ids`).
- `GET /ledger-lines?partner_key=&partner_type=&invoice_flag=&page=&pageSize=`: sổ chi tiết của một đối tác, mới nhất trước (`entryNo`, `entryDate`, `status`, `sourceType`, `sourceId`, `accountCode`, `invoiceFlag`, `debit`, `credit`, `branchId`). `partner_key` là `id` của dòng danh sách, đi qua tham số, không ghép chuỗi.
- Đối tượng của dòng lấy từ `journal_entry_lines_finance.partner_id` (skill `business-partners-core`, mục danh mục dùng chung). Hóa đơn bán ra không có MST bên mua chưa tìm được đối tác nên rơi vào `UNASSIGNED`.
- Xem gộp nhóm liên kết (2026-12-24, KINDU-6189): `group_links=1` trên danh sách và `column-options` gộp các đối tác nối nhau bằng liên kết `SAME_ENTITY` (hai chiều, bắc cầu, bỏ liên kết đã xóa mềm) thành một dòng khóa `GROUP:<id đối tác đại diện>`; các cột tiền cộng lại, tên và MST lấy của đối tác đại diện, `memberCount` là số đối tác của nhóm, `members` là các dòng đã gộp (`id`, `taxCode`, `partnerName`, `ledgerBalance`, `balanceAmount`). Không gộp thì `memberCount` = 1, `members` = null. `ledger-lines` nhận `partner_key=GROUP:<id>` và trả dòng của cả nhóm; khóa sai trả rỗng. SQL ở `helpers/partner-group-debts.sql.ts`. Tổng toàn bảng không đổi khi bật gộp.
- Chưa làm: Tổng quan, xuất Excel, cấn trừ từ trang V2; phần hóa đơn của dòng nhóm (web chỉ hiện sổ chi tiết và danh sách thành viên).
- Spec: `invoice-debts-query.service.spec.ts` (11 case). Smoke: `rbac-branch-scope` thêm 2 kiểm tra sổ chi tiết.
- Web: cột sổ cái, ô lọc Y (`data-testid="invoice-debts-flag-filter"`), drawer có `PartnerDebtLedgerLines` (`data-testid="partner-debt-ledger"`), bấm nguồn mở chứng từ qua `JournalSourceLink` của `@/v2/core/journal-entries`. `tableId` đổi thành `erp-invoice-debts-ledger-v2-<tab>`.

## Số dư chờ hóa đơn (2026-12-25, KINDU-6234)

- `GET api/v2/invoice-debts-finance/pending-invoices?partner_type=SUPPLIER|CUSTOMER&search=&page=&pageSize=` (mặc định `SUPPLIER`, cùng quyền và phạm vi chi nhánh với danh sách công nợ). Mỗi dòng là một đối tượng ở một chi nhánh: `partnerId`, `taxCode`, `partnerName`, `branch*`, `balance`, `pendingBalance`, `firstEntryDate`, `lastEntryDate`; `extraData` có `accountId`, `totalBalance`, `totalPendingBalance`.
- `SUPPLIER` đọc TK treo bên mua (335), `CUSTOMER` đọc bên bán (3387). `balance` = Có trừ Nợ, tính bút toán chờ duyệt và đã duyệt. Số âm là hóa đơn đã tất toán nhiều hơn số treo.
- `PendingInvoiceBalanceService`, SQL ở `helpers/pending-invoice-balances.sql.ts`.
- Web: tab "Chờ hóa đơn" ở trang Công nợ V2 (`components/organisms/pending-invoice-panel`), E2E `garage-pending-invoices`.
