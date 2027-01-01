---
name: garage-cashflow
description: Module tri thức Quản lý Thu Chi Xưởng (Garage Cashflow) trong erp-api (kgara-api-core). Chứa toàn bộ database schema (kgara_cashflow_vouchers), DTOs, API endpoints, logic tạo phiếu cấn trừ tự động (kgara_case_settlements), và dashboard thống kê thu chi độc lập với cashflow chung của ERP.
---

# 📦 Module Tri Thức: Garage Cashflow (Thu chi xưởng) - Backend (`erp-api`)

> **KGara đã ngừng, đồng bộ bị khóa (2026-12-21, KINDU-5634).** Code còn giữ, gắn `@deprecated`. Mọi mô tả "Đồng bộ KGara" bên dưới chỉ là lịch sử. Khóa ba lớp: UI `KGARA_SYNC_UI_ENABLED=false` (`erp-web/src/v2/shared/constants/kgaraSync.ts`); API cờ `KGARA_API_ENABLED` mặc định tắt, 10 `POST /greenway/sync/*` và cổng V2 trả 410 "KGara đã ngừng, không còn đồng bộ." (`kgara-api-core/helpers/kgara-availability.helper.ts`); `KgaraClientService` không gửi request. Đọc bảng `kgara_*`, lịch sử, nhãn nguồn và "Xuất Excel" vẫn dùng được. Bật lại: `KGARA_API_ENABLED=true` và restart API, đổi cờ web rồi deploy.

## 1. Tổng quan Nghiệp vụ
Module **Garage Cashflow** quản lý luồng tiền thu/chi đặc thù của xưởng (Garage). Tính năng này được thiết kế ĐỘC LẬP hoàn toàn với Cashflow chung của ERP (`erp_cash_vouchers`, `erp_bank_transactions`), nhưng cung cấp khả năng tham chiếu/liên kết đến các phiếu ngân hàng hoặc sổ quỹ của ERP.
- Đóng vai trò là sổ quỹ trung tâm của Garage.
- Khi tạo thu/chi có gắn với Phiếu dịch vụ (`case_id`), hệ thống tự động sinh và cập nhật các dòng cấn trừ vào bảng `kgara_case_settlements` để đối soát và tính công nợ.

## 2. Database Schema & Quan hệ Dữ liệu
**Bảng chính**: `kgara_cashflow_vouchers`
- `id` (uuid, PK)
- `voucher_code` (varchar 50, UNIQUE) - VD: `PT-GARA-YYMMDD-XXX`, `PC-GARA-YYMMDD-XXX`
- `voucher_type` (varchar 20) - `RECEIPT` hoặc `PAYMENT`
- `amount` (numeric 18,2, default 0) - Số tiền
- `trans_date` (date) - Ngày giao dịch
- `case_id` (uuid, FK -> `kgara_cases`, nullable) - Tham chiếu Phiếu dịch vụ liên quan
- `license_plate` (varchar 50, nullable) - Biển số xe gắn với phiếu (auto sync từ `kgara_cases.bien_so_xe` hoặc nhập tay)
- `payment_method` (varchar 50, nullable) - Phương thức thanh toán thuần túy (Tiền mặt, Chuyển khoản, Chuyển khoản khác, Thẻ tín dụng, Khác)
- `payment_content` (varchar 100, nullable) - Nội dung thanh toán / mục đích thu chi. Danh mục chuẩn ở `kgara-api-core/helpers/garage-cashflow-catalog.ts` (số thứ tự là dữ liệu đang lưu, không đánh lại).
  - **Phiếu thu**: `1. KH thanh toán`, `2. Tất toán`, `3. BH thanh toán`, `8. Cấn trừ`, `12. Hoàn ứng`, `13. Khác`.
  - **Phiếu chi**: `4. HHBH`, `5. HH Bán hàng`, `6. HH Xưởng` (hoa hồng DV xưởng, 10% lợi nhuận ròng P&L), `6.1. HH môi giới`, `6.2. HH giám định viên`, `6.3. HH chung` (hoa hồng theo đơn từ KGara), `7. Ứng trước`, `8. Cấn trừ`, `9. Phụ tùng / vật tư`, `10. Vật tư tiêu hao`, `11. Chi phí vận hành`, `12. Chi ngoài phiếu dịch vụ`, `13. Khác`.
    - "Chi vượt phần NCC" (D15): ở phiếu dịch vụ đã tách dòng hoa hồng trên `debts_garage`, tiền chi thường quá phần NCC không tính là đã chi, còn phải trả. V1: `supplierExcessSql` (`utils/kgara-commission.sql.ts`), mọi màn đọc qua `helpers/kgara-case-paid.helper.ts` / `buildCasePayableExprs`; API trả `chiVuotNcc` (danh sách phiếu, công nợ theo khách) và `breakdown.payments.supplierExcess` (tóm tắt tài chính). V2: `LEGACY_SUPPLIER_EXCESS_SQL`; `supplierExcessAmount`, `payable.supplierExcess`. Số tiền thực chi (sổ quỹ, lãi tiền mặt) vẫn gồm khoản này. Sửa một bản phải sửa bản kia, bộ ca `kgara-supplier-excess.cases.ts`.
  - `6.1`, `6.2`, `6.3`, `12` bắt buộc gắn phiếu dịch vụ (`CASE_LINKED_PAYMENT_CONTENTS`). `6.x` còn bị chặn nếu phiếu không có khoản đó trên KGara.
  - `10` và `12` (cùng `4. HHBH`) không sinh settlement, được ghi vào garage-opex (`OPEX_ROUTED_PAYMENT_CONTENTS`) khi Đã duyệt hoặc Đã chi; `10`, `12` thuộc Giá vốn. `12. Chi ngoài phiếu dịch vụ` (2026-11-30) dùng cho khoản chi cho một phiếu nhưng không nằm trong chi phí phiếu: không đổi chi phí, lãi, đã chi, còn phải trả của phiếu.
  *(Đã chạy migration `20261018150000-RenameHhThuongToHhXuong` đổi nhãn 6. HH Thưởng thành 6. HH Xưởng trong DB).*
- `is_auto_commission` (boolean, default false) - Đánh dấu phiếu hoa hồng sinh tự động từ P&L report.
- `pnl_period_year` (smallint, nullable) - Năm kỳ P&L nguồn.
- `pnl_period_month` (smallint, nullable) - Tháng kỳ P&L nguồn.
- `pnl_commission_type` (varchar 20, nullable) - Loại hoa hồng P&L (`'HOA_HONG_SALE'` hoặc `'HOA_HONG_DV'`).
- `pnl_commission_anchor_id` (uuid, nullable) - FK tham chiếu phiếu gốc đã `PAID` (dùng cho phiếu chênh lệch delta).
- `payment_status` (varchar 30, nullable) - Trạng thái thanh toán của phiếu thu (RECEIPT) và phiếu chi (PAYMENT):
  - **Phiếu chi (PAYMENT)**:
    - `PENDING`: "Chờ duyệt" (mặc định khi tạo mới phiếu chi hoặc khi P&L bơm tự động)
    - `APPROVED`: "Đã duyệt"
    - `PAID`: "Đã chi" (chỉ khi Đã chi mới tạo settlement trừ công nợ nếu không thuộc nhóm OPEX hoặc nhóm Hoa hồng).
    - **Quy tắc Settlements Guard**: Mọi nội dung thanh toán thuộc nhóm Hoa hồng (`4. HHBH`, `5. HH Bán hàng`, `6. HH Xưởng`, `6.1`, `6.2`, `6.3`), dù có gắn `case_id` để theo dõi, khi sang `PAID` **TUYỆT ĐỐI KHÔNG cấn trừ vào phiếu dịch vụ / không sinh settlement**.
    - **Quy tắc Delta Lock**: Phiếu hoa hồng đã `PAID` không bao giờ bị sửa `amount`. Khi P&L thay đổi tạo chênh lệch, hệ thống tự động tách phiếu mới ở trạng thái `PENDING` cho phần `delta`.
  - **Phiếu thu (RECEIPT)**:
    - `EXPECTED`: "Dự thu" (tiền chưa vào quỹ/tài khoản, **KHÔNG** tạo bản ghi cấn trừ `kgara_case_settlements` và không trừ công nợ của Case). Hỗ trợ tự sinh tự động từ `GarageCaseForecastService` khi phiếu dịch vụ hoàn thành (`newStatus === 3`).
    - `PAID` (hoặc `NULL` trong dữ liệu lịch sử): "Đã thu" (tiền đã thực thu, tự động tạo `kgara_case_settlements` và tính trừ công nợ của Case).
    - `CANCELLED`: "Hủy" (phiếu dự thu tự động bị hủy khi phiếu dịch vụ revert trạng thái từ Hoàn tất về trạng thái khác).
- `is_auto_expected` (boolean, default false) - Đánh dấu phiếu dự thu sinh tự động từ sự kiện hoàn tất phiếu dịch vụ (`GarageCaseForecastService`).
- `partner_name` (varchar 255, nullable) - Tên đối tác (auto sync từ case hoặc nhập tay)
- `erp_bank_transaction_id` (uuid, FK -> `erp_bank_transactions`, nullable) - Tham chiếu sao kê ngân hàng ERP
- `erp_cash_voucher_id` (uuid, nullable) - Tham chiếu phiếu thu/chi sổ quỹ ERP
- `note` (text, nullable)
- `created_by` (varchar 255, nullable) - Lưu email/user id của người tạo phiếu (lấy động 100% từ `req.user.email` của phiên đăng nhập)
- `created_at` (timestamptz), `updated_at` (timestamptz)

### Cơ chế Tự động Dự Thu từ Phiếu Dịch Vụ (`GarageCaseForecastService`)
1. **Rule 1 — Sinh / Cập nhật Dự thu (status -> 3)**:
   - Khi case chuyển sang Hoàn tất (`newStatus === 3`), hệ thống tự sinh hoặc cập nhật phiếu RECEIPT có mã `DT-GARA-YYMMDD-XXX` với `payment_status = 'EXPECTED'`, `is_auto_expected = true`.
   - `trans_date`: `ngayHoanThanhCongViec + 7 ngày` (nếu null dùng hôm nay + 7 ngày).
   - `amount`: `tienConPhaiThanhToan`.
   - **Guard đã thu đủ**: Nếu `tienConPhaiThanhToan <= 0` (phiếu đã thanh toán đủ), hệ thống **TUYỆT ĐỐI KHÔNG sinh phiếu dự thu 0 đ**. Nếu case đã có phiếu auto `EXPECTED` trước đó thì tự động chuyển sang `CANCELLED` (amount = 0).
   - Nếu case đã có phiếu dự thu auto trước đó: cập nhật lại số tiền, ngày giao dịch và mở lại `EXPECTED` nếu trước đó đang `CANCELLED`.
   - **Bảo vệ**: Nếu phiếu đã được thực thu (`PAID`) hoặc duyệt (`APPROVED`), hệ thống tuyệt đối không can thiệp.
2. **Rule 2 — Hủy Dự thu khi Revert khỏi Hoàn tất (previousStatus === 3 && newStatus !== 3)**:
   - Khi case rời khỏi Hoàn tất (ví dụ quay lại Đang sửa, Báo giá hoặc Hủy), toàn bộ phiếu auto có trạng thái `EXPECTED` của case này sẽ tự động chuyển sang `CANCELLED`. Phiếu đã `PAID`/`APPROVED` không bị ảnh hưởng.
3. **Công cụ Backfill Lịch Sử (`scripts/backfill-garage-forecast.ts`)**:
   - Hỗ trợ quét và bù phiếu dự thu cho các phiếu hoàn tất trong quá khứ (`--dry-run`, `--env=...`), tự động loại trừ các phiếu đã thu đủ.


**Ràng buộc & Index**:
- Khóa ngoại liên kết tới `kgara_cases.id` và `erp_bank_transactions.id` với `ON DELETE SET NULL`.
- Các chỉ mục: `IDX_gara_cashflow_code`, `IDX_gara_cashflow_case`, `IDX_gara_cashflow_trans_date`, `IDX_gara_cashflow_license_plate`, `IDX_gara_cashflow_payment_method`, `IDX_gara_cashflow_payment_content`, `IDX_gara_cashflow_payment_status`.

**Sự thay đổi ở** `kgara_case_settlements`:
- Được thêm trường `cashflow_voucher_id` (uuid, FK -> `kgara_cashflow_vouchers.id`, `ON DELETE SET NULL`) để mapping tự động từ phiếu thu/chi sang phiếu cấn trừ.

## 3. Cấu trúc Source Code Backend
Thuộc phân hệ `kgara-api-core`:
```text
src/kgara-api-core/
├── hub/                                  # 🌟 GARAGE DOMAIN HUB (Orchestrator)
│   ├── garage-hub.service.ts             # Facade Hub Service (< 150 LoC)
│   ├── garage-hub.types.ts               # Domain Event contracts & interfaces
│   └── handlers/                         # Domain Action Handlers (< 250 LoC)
│       ├── garage-case-lifecycle.handler.ts # UC1: Transition vụ việc & dự thu
│       ├── garage-cashflow-settle.handler.ts# UC2: Xử lý phiếu chi sang OPEX & settlement
│       └── garage-pnl-commission.handler.ts # UC3: Chốt hoa hồng P&L & delta lock
├── entities/
│   ├── kgara_cashflow_voucher.entity.ts
│   └── kgara_case_settlement.entity.ts (cập nhật mapping cashflow_voucher_id)
├── dto/
│   └── garage-cashflow.dto.ts (Create, Update, List Query, Dashboard DTOs, KgaraCashflowVoucherResponseDto & toKgaraCashflowVoucherResponse)
├── controllers/
│   └── garage-cashflow.controller.ts (Base path: /api/v1/greenway/cashflow-vouchers, Return Zero-Entity Leaking DTO)
└── services/
    ├── garage-cashflow.service.ts (Facade Service Pattern, Clean DI Constructor)
    ├── garage-cashflow-transaction.service.ts (Sub-Service quản lý tạo, sửa, xóa, cấn trừ, transaction lock)
    ├── garage-case-forecast.service.ts (Quản lý tự động sinh / cập nhật / hủy phiếu dự thu DT-GARA)
    └── engines/
        ├── garage-cashflow-query.engine.ts (Sub-Service query, get list, selective column projection, options, filter)
        └── garage-cashflow-dashboard.engine.ts (Sub-Service tính toán KPI, method/content breakdowns, trend 6 tháng & top 5 txns)
```

## 4. Danh sách API Endpoints & RBAC Contract

**Controller**: `GarageCashflowController`
**Base Route**: `/api/v1/greenway/cashflow-vouchers`
**Yêu cầu quyền**: Resource `GARAGE_CASHFLOW` (`garage_cashflow`) (thuộc hệ thống Role-Based Access Control, tách riêng độc lập khỏi `GARAGE`).

| HTTP Method | Endpoint | Quyền (Action) | Mô tả |
|-------------|----------|----------------|-------|
| `GET` | `/` | `READ` | Lấy danh sách phiếu thu/chi xưởng (phân trang, filter theo date, type, case_id). Trả về `ListKgaraCashflowVouchersResponseDto` (`data`, `total`, `totalPages`, và `totals: { grandTotalThu, grandTotalChi, cumulativeThu, cumulativeChi }`) theo chuẩn `/standardize-table`. |
| `GET` | `/column-options` | `READ` | Lấy danh sách giá trị option phân trang cho bộ lọc cột (dynamic column filters). |
| `GET` | `/dashboard` | `READ` | Thống kê KPI (tổng thu, chi, net, số phiếu), breakdown theo phương thức và nội dung thanh toán, xu hướng 6 tháng gần nhất và Top 5 giao dịch thu/chi lớn nhất. Nhận `GarageCashflowDashboardQueryDto` (`dateFrom`, `dateTo`, `branchId`, `paymentMethod`, `paymentStatus`), trả về `GarageCashflowDashboardResponseDto` (Zero-Entity Leaking). |
| `POST` | `/` | `CREATE` | Tạo phiếu mới. Nếu có `case_id`, tự động tạo record cấn trừ trong `kgara_case_settlements`. Trả về `KgaraCashflowVoucherResponseDto`. |
| `PUT` | `/:id` | `UPDATE` | Cập nhật phiếu thu/chi. Tự động đồng bộ sang record cấn trừ tương ứng. Trả về `KgaraCashflowVoucherResponseDto`. |
| `DELETE` | `/:id` | `DELETE` | Xóa phiếu thu/chi, đồng thời xóa record cấn trừ liên kết. |

## 5. Logic Nghiệp vụ & Kiến trúc Chuẩn Hóa (/erp-api-structure)
- **Zero-Entity Leaking Mandate (Pattern D)**:
  - 100% Endpoints của `GarageCashflowController` không trả trực tiếp TypeORM Entity `KgaraCashflowVoucher` ra ngoài.
  - Sử dụng hàm chuẩn hóa `toKgaraCashflowVoucherResponse(voucher: KgaraCashflowVoucher): KgaraCashflowVoucherResponseDto` để map dữ liệu an toàn.
  - Quan hệ `case` và `erpBankTransaction` được bóc tách sang `KgaraCashflowCaseResponseDto` và `KgaraCashflowBankTransactionResponseDto`, triệt tiêu hoàn toàn rò rỉ các trường nhạy cảm hoặc cấu trúc entity nội bộ.
- **Query Engine Selective Projection (Pattern C)**:
  - Trong `GarageCashflowQueryEngine.listVouchers`, tuyệt đối KHÔNG sử dụng `leftJoinAndSelect('voucher.case', 'case')` vì `KgaraCase` chứa cột `raw_data` JSONB rất lớn (>100KB-500KB từ danh sách vật tư/công dịch vụ).
  - Sử dụng `leftJoin` kết hợp `addSelect` chỉ chiếu đúng 5 trường cần thiết: `case.id`, `case.soChungTu`, `case.bienSoXe`, `case.khachHangName`, `case.khachHangCode`.
  - Giúp tối ưu hóa tốc độ truy vấn database, tiết kiệm băng thông và giảm 99% kích thước bộ nhớ trả về.
- **Express Body Parser & Exception Handling (10MB & HTTP 413)**:
  - Cấu hình tại `erp-api/src/main.ts` nâng giới hạn `bodyParser` lên 10MB: `json({ limit: '10mb' })` và `urlencoded({ limit: '10mb', extended: true })`.
  - `AllExceptionsFilter` (`src/common/filters/all-exceptions.filter.ts`) tự động bắt lỗi `PayloadTooLargeError` hoặc HTTP status 413 từ Express/Body-Parser để trả về mã chuẩn HTTP 413 Payload Too Large thay vì rơi vào 500 Internal Server Error.
- **Transaction Safety & Audit Trail (`/erp-api-structure`)**:
  - Toàn bộ thao tác Create, Update, Delete đều sử dụng `queryRunner.startTransaction()` để đảm bảo tính nhất quán (ACID) giữa bảng `kgara_cashflow_vouchers` và `kgara_case_settlements`.
  - Tích hợp `AuditCoreService` với Clean DI constructor (`@Optional() private readonly auditCoreService?: AuditCoreService`).
  - Tự động ghi nhận `recordAction` vào `erp_audit_logs` khi tạo mới (`actionType: 'CREATE'`), cập nhật (`actionType: 'UPDATE'` kèm `beforeSnapshot` và `afterSnapshot`), và xóa (`actionType: 'DELETE'`).
  - **Dynamic User Context Extraction**: Controller trích xuất `@Req() req: any`, truyền `req?.user` (`{ sub, email }`) xuống Service. Khi tạo phiếu, gán `newVoucher.createdBy = user?.email || user?.sub`. Khi ghi audit log, truyền tường minh `actorUserId: user?.sub`, `actorEmail: user?.email`.
  - Phía Web (`GarageCashflowDrawer`) tự động lấy nhật ký kiểm toán từ API `/api/v1/audit-logs-core/garage_cashflow_voucher/:id/timeline` và kết hợp với baseline metadata qua `mergeAuditItems` để hiển thị trong Tab **"Lịch sử & Kiểm duyệt"** (`DrawerAuditTimeline`).
  - **Timeline Smart Actor Rendering**: `DrawerAuditTimeline` hiển thị ưu tiên `actorEmail` (hoặc `{actorName} ({actorEmail})` nếu có tên riêng), fallback thông minh sang `currentUserEmail` từ `useAuthStore` cho các phiếu cũ chưa có `createdBy`.
- **Auto-Sync Settlements**:
  - Khi **tạo** Voucher có `caseId`, hệ thống tự sinh `KgaraCaseSettlement` với `sourceChannel = 'ON_SYSTEM'`, `paymentMethod = 'CASH'`, `payerType` do DTO `payerType` (KH|BH) quyết định; bỏ trống thì `resolveReceiptPayerType` tự gán BH khi phiếu có phần BH và số tiền khớp phần BH còn thiếu (±1.000đ), ngược lại KH; phiếu chi luôn KH. Sửa phiếu giữ payer đã lưu, đổi khi gửi `payerType` hoặc khi đổi phiếu dịch vụ/loại phiếu (tính lại). Response phiếu (tạo, sửa, danh sách) có `payerType` lấy từ settlement. Dữ liệu cũ gắn BH bằng `scripts/backfill-receipt-payer-type.ts` (dry-run mặc định; phiếu mơ hồ chỉ liệt kê). Web: drawer phiếu thu có field "Bên thanh toán" (Tự động / Khách hàng / Bảo hiểm), chỉ hiện với phiếu thu có phiếu dịch vụ. **Phiếu chi** chỉ sinh settlement khi `payment_status = 'PAID'` và `payment_content` không phải `4. HHBH` / `8. Vật tư tiêu hao` (xem mục "Quy tắc phiếu chi" cuối file).
  - Khi **cập nhật** Voucher (thay đổi `amount`, `date`, `caseId`), hệ thống dò tìm `KgaraCaseSettlement` qua `cashflowVoucherId` để cập nhật đồng bộ, hoặc xóa đi (nếu `caseId` bị gỡ), hoặc tạo mới (nếu `caseId` mới được thêm vào).
  - Khi **xóa** Voucher, hệ thống tự động kiểm tra và xóa `KgaraCaseSettlement` tương ứng nếu có.
- **Mã tự động**: `voucherCode` nếu client không truyền lên sẽ tự sinh theo format: `PT-GARA-YYMMDD-XXX` hoặc `PC-GARA-YYMMDD-XXX`.
- **Sorting & Filtering Động**: Hỗ trợ sort nhiều field (parse từ `sorts` query param CSV).
  - ⚠️ **Lưu ý sống còn về TypeORM QueryBuilder Sorting**: Khi sử dụng phân trang `skip/take` hoặc `getManyAndCount()`, TypeORM gọi hàm nội bộ `createOrderByCombinedWithSelectExpression` và dùng `alias.metadata.findColumnWithPropertyPath(propertyPath)` để map cột. Do đó, các trường truyền vào `orderBy()` và `addOrderBy()` **BẮT BUỘC phải là Entity Property Path (camelCase)**: `voucher.transDate`, `voucher.createdAt`, `voucher.voucherCode`, `voucher.amount`, `voucher.partnerName`, `voucher.licensePlate`, `case.soChungTu`. Tuyệt đối KHÔNG truyền trực tiếp tên cột DB dạng snake_case (`voucher.trans_date`), vì sẽ gây crash runtime: `TypeError: Cannot read properties of undefined (reading 'databaseName')`.
  - **Thứ tự sắp xếp mặc định**: `voucher.transDate DESC, voucher.createdAt DESC, voucher.voucherCode DESC` (ưu tiên ngày chứng từ mới nhất lên đầu; nếu trùng ngày thì xếp theo thời điểm tạo mới nhất; tie-breaker theo mã phiếu để đảm bảo phân trang ổn định). Phía web khởi tạo state `sorts = ['-transDate']`.
  - Đối với bộ lọc `applyMultiKeywordFilter` và `getColumnOptions`: tiếp tục dùng raw SQL với snake_case (`case.khach_hang_name`, `case.bien_so_xe`, `case.so_chung_tu`).

## 6. Tích hợp Liên Module
- **erp-bank-transactions**: Lưu tham chiếu qua trường `erpBankTransactionId` (không ràng buộc cứng business logic, chỉ dùng cho tra cứu chéo/đối soát). Khi get list hoặc view detail, queryBuilder `leftJoin` chọn lọc `id`, `transactionCode`, `transDate`, `amount`.
- **erp-cash-vouchers**: Lưu tham chiếu qua trường `erpCashVoucherId`.
- **kgara-cases**: Chỉ phiếu THU lấy `khachHangName` từ `KgaraCase` làm đối tác mặc định (xem mục "Luật phiếu theo loại"). Hiển thị `soChungTu` qua selective join.

## 7. Cấu trúc Source Code Frontend (Web)
Tuân thủ nghiêm ngặt **Atomic UI** (Folder-per-Component, < 180 LoC/file, co-located tests, No Blue Mandate) theo `/erp-ui-structure`:
```text
src/modules/garage/components/
├── molecules/
│   ├── payment-method-combobox/     (Molecule dropdown chọn phương thức TT thuần túy: Tiền mặt, Chuyển khoản, Thẻ tín dụng, Khác, < 40 LoC)
│   ├── payment-content-combobox/    (Molecule dropdown chọn nội dung TT: 12 options có số thứ tự, < 40 LoC)
│   └── cashflow-amount-input/       (Molecule input số tiền: format phân cách hàng nghìn vi-VN, đọc số bằng chữ qua readVietnameseCurrency, 100% i18n, < 90 LoC)
└── organisms/
    ├── garage-cashflow-table/       (Organism Data Table chuẩn, < 180 LoC/file)
    │   ├── index.ts
    │   ├── GarageCashflowTable.tsx  (Main component, tích hợp summaryRow, < 180 LoC)
    │   ├── GarageCashflowTable.summary.tsx (Xây dựng summaryRow chuẩn /standardize-table qua SubtotalSummaryCell, < 150 LoC)
    │   ├── GarageCashflowTable.columns.tsx (Cấu hình các cột gồm Cột Phương thức TT, Nội dung TT & Cột Trạng thái, < 180 LoC)
    │   ├── GarageCashflowTable.actions.tsx (Bóc tách Action Column riêng biệt, < 50 LoC)
    │   ├── GarageCashflowTable.paymentCells.tsx (Renderers badge Phương thức TT, Nội dung TT & Trạng thái thanh toán, < 120 LoC)
    │   ├── GarageCashflowTable.helper.tsx (Renderers chung & Date range header, < 160 LoC)
    │   ├── GarageCashflowTable.hook.ts (Fetch dữ liệu, filters, sorts, expose totals, < 180 LoC)
    │   ├── GarageCashflowTable.type.ts (Option constants cho Method & Content)
    │   └── GarageCashflowTable.test.tsx (Co-located Unit Test bao phủ summary row & actions)
    ├── garage-cashflow-drawer/      (Organism Drawer chuẩn Atomic & Top Tabs < 180 LoC)
    │   ├── index.ts
    │   ├── GarageCashflowDrawer.tsx (Khung StandardFormDrawer với Top Navigation Tabs: "Chi tiết" & "Lịch sử & Kiểm duyệt", < 180 LoC)
    │   ├── GarageCashflowDrawer.hook.ts (Form state, validation, mutations, remote audit timeline, < 180 LoC)
    │   ├── GarageCashflowDrawer.state.ts (Initial state, DTO payloads, computeAuditDiffs, < 140 LoC)
    │   ├── GarageCashflowDrawer.helper.ts (Baseline audit items, duplicate check helpers, < 160 LoC)
    │   ├── GarageCashflowDrawer.type.ts (< 30 LoC)
    │   ├── GarageCashflowDrawerGeneralSection.tsx (Grid 2 cột: Tích hợp CashflowAmountInput, PaymentContentCombobox, 100% i18n, < 150 LoC)
    │   ├── GarageCashflowDrawerViewSection.tsx (Sub-section View Mode bóc tách < 70 LoC)
    │   ├── GarageCashflowDrawerSettlementSection.tsx (< 90 LoC)
    │   └── GarageCashflowDrawer.test.tsx (Co-located Unit Test bao phủ Tabs & Timeline)
    └── garage-cashflow-list/
        ├── GarageCashflowList.tsx   (Wrapper kết nối Table và Drawer)
        └── GarageCashflowList.test.tsx (Co-located Unit Test)
```
- **Cấu trúc Điều hướng & Tích hợp Trang (`/garage-debts` & Sidebar)**:
  - **Tích hợp Tab Thu Chi Xưởng vào Công nợ Garage (`GarageDebts`)**: Danh sách thu chi xưởng (`GarageCashflowList`) được tích hợp làm tab thứ 4 (tab cuối cùng: `Tổng quan` ➔ `Phải thu` ➔ `Phải trả` ➔ `Thu chi xưởng`) trong trang Công nợ Garage (`GarageDebts` - route `/garage-debts`).
  - **Tối Ưu Hóa & Làm Sạch Form State Drawer (`GarageCashflowDrawer.hook.ts`)**:
    - Khi mở drawer chỉnh sửa, form state được khởi tạo tường minh từng trường (không dùng `...voucher` spread) để ngăn chặn việc ngậm đối tượng `case` và các thuộc tính JSONB phức tạp.
    - Trước khi gửi request `PUT /:id` hoặc `POST /`, payload được sanitize sạch sẽ, chỉ giữ lại đúng các trường hợp lệ của `UpdateGarageCashflowVoucherDto` / `CreateGarageCashflowVoucherDto` (loại bỏ `case`, `rawData`, `erpBankTransaction`, `createdAt`, v.v.), giảm kích thước request từ >100KB xuống dưới 500 bytes.
  - **Secondary Drawer Icon cho Cột Mã PDV (`caseCode`)**:
    - Trong bảng `GarageCashflowTable`, tại cột **Mã PDV**, thành phần `TableText` được kích hoạt thuộc tính `onDrawerClick` (icon `PanelRightOpen`, tooltip `"Xem chi tiết phiếu dịch vụ"`).
    - Callback `onOpenCaseDetail` được truyền từ `GarageCashflowList` xuống bảng `GarageCashflowTable` và hàm helper `renderCaseCodeCell`.
    - Khi người dùng click icon Drawer trên dòng bất kỳ có liên kết Mã PDV, hệ thống tự động mở Drawer chi tiết phiếu dịch vụ (`GarageCaseStandaloneDrawer`) ngay tại trang mà không cần điều hướng.
  - **Tab Visibility RBAC**: Tab "Thu chi xưởng" chỉ hiển thị khi người dùng có quyền `GARAGE_CASHFLOW:READ`. Truy cập trực tiếp qua URL `?tab=cashflow` khi thiếu quyền sẽ tự động fallback an toàn về tab `overview`.
  - **Phân quyền Context Menu Xóa & Action Menu**: Chỉ người dùng có quyền `GARAGE_CASHFLOW:DELETE` (`canDelete === true` và `onDelete` được truyền vào) mới thấy mục "Xóa phiếu" trong chuột phải và nút ba chấm (`...`). Người không có quyền DELETE bị ẩn hoàn toàn 100% mục xóa (không render DOM item).
  - **Dọn dẹp Dead Code**: Trang tổng quan `GarageCashflowDashboard` và file `GarageCashflowPage.tsx` đã được xóa bỏ hoàn toàn. Route alias `"garage-cashflow"` trong `App.tsx` tự động chuyển tiếp sang `() => <GaragePartners initialTab="cashflow" />`.
  - **Chuẩn Hóa Column Filter & Query Engine (`GarageCashflowQueryEngine`)**:
    - Hỗ trợ lọc ngày độc lập `transDate` (`from..to`) và `createdAt`.
    - Hỗ trợ lọc tiền vào (`thu`: `voucher_type = 'RECEIPT'`) và tiền ra (`chi`: `voucher_type = 'PAYMENT'`) theo khoảng tiền `min..max` hoặc danh sách số tiền chính xác. Helper `applyAmountColumnFilter` trong `garage-cashflow-query.engine.ts` xử lý cả hai cột.
    - `__BLANK__` trên cột `thu`/`chi` nghĩa là phiếu thuộc loại còn lại: Tiền vào trống = phiếu chi (`voucher_type <> 'RECEIPT'`), Tiền ra trống = phiếu thu (`voucher_type <> 'PAYMENT'`). Kết hợp với số tiền bằng OR; khoảng `min..max` vẫn giới hạn đúng loại phiếu của cột.
    - Hỗ trợ lọc rỗng `__BLANK__` cho các trường nullable (`caseCode`, `licensePlate`, `note`).
    - Sentinel `__ALL_MATCHING__` (popover "Chọn tất cả kết quả tìm kiếm") không bao giờ đi vào SQL: engine bỏ qua mảng có phần tử đầu là sentinel; FE hook cũng loại bỏ trước khi gửi. Cột Trạng thái, Phương thức TT, Nội dung TT dùng `enableSelectAllMatching: false`.
    - Giá trị lọc `paymentStatus` (`applyPaymentStatusFilter`): tab Dự thu/Dự chi dùng `EXPECTED`, `PENDING`, `APPROVED` (Đã duyệt, chỉ ở tab này); tab Thu/Chi dùng `RECEIPT_PAID` (Đã thu) và `PAYMENT_PAID` (Đã chi). `PAID` cũ vẫn chạy như cả hai nhóm "đã".
    - Phía client: cột `paymentMethod` sử dụng Client Select Filter (`filterOptions`).
  - **Sidebar GARAGE Phẳng Hóa**: Section GARAGE trên Sidebar đã được phẳng hóa thành 3 mục trực tiếp (không còn popup submenu trung gian):
    - **Mục 1**: `Phiếu dịch vụ` (`garage-cases` | Icon: `FileSpreadsheet`)
    - **Mục 2**: `Công nợ garage` (`garage-debts` | Icon: `Users`)
    - **Mục 3**: `Chi phí vận hành Garage` (`garage-opex` | Icon: `ReceiptText`)
  - **Command Palette Search**: Item `garage-cashflow` độc lập đã được gỡ bỏ; các từ khóa "thu chi xưởng", "dòng tiền xưởng", "sổ quỹ", "garage cashflow" được tích hợp trực tiếp vào mục `garage-debts`.
  - **Chuẩn Hóa Sắp Xếp (Sorting Architecture) & Chuẩn /standardize-table (`sorts` & `sorts[]`)**:
    - **Server-Side Tự Động Sort Mặc Định**: Khi client không truyền tham số sort (vừa vào tab Thu chi xưởng), `GarageCashflowQueryEngine` luôn tự động áp dụng `voucher.transDate DESC, voucher.createdAt DESC, voucher.voucherCode DESC`. Dữ liệu trả về luôn sắp xếp theo ngày giao dịch mới nhất mà không cần client phải chủ động bấm sort.
    - **TypeORM Entity Property Paths**: Toàn bộ biểu thức `orderBy` và `addOrderBy` trong `GarageCashflowQueryEngine` bắt buộc sử dụng camelCase Property Path của Entity (`voucher.transDate`, `voucher.createdAt`, `voucher.voucherCode`, `voucher.amount`, `case.soChungTu`, v.v.), tránh dùng snake_case cột DB để không kích hoạt lỗi TypeORM `databaseName` khi gọi `getManyAndCount()`.
    - **Client-Side Chuẩn `/standardize-table`**:
      - `GarageCashflowTable.hook` và `useGarageCashflowList` khởi tạo `sorts: []` (mặc định rỗng, tuyệt đối không hardcode client sort state).
      - Khi `sorts.length === 0`, client truyền `sorts: undefined` (Axios không gửi param `sorts` lên URL).
      - `GarageCashflowTable.hook` cung cấp `toggleSort(key)` chuẩn 3 chu kỳ (`none -> asc -> desc -> none`) và kết nối trực tiếp vào `onSort` của `SpreadsheetPageTemplate`/`DataTable`.
    - **Hỗ Trợ Đa Dạng Client (`sorts` và `sorts[]`)**:
      - `ListKgaraCashflowVoucherQueryDto` khai báo cả `@IsOptional() sorts?: string | string[];` và `@IsOptional() 'sorts[]'?: string | string[];` để vượt qua NestJS `ValidationPipe` ({ `whitelist: true`, `forbidNonWhitelisted: true` }).
      - `GarageCashflowQueryEngine` đọc `rawSorts = query.sorts || query['sorts[]']`, hỗ trợ parse an toàn cả mảng (`['-transDate']`), chuỗi đơn (`'-transDate'`), hoặc chuỗi nhiều trường phân tách bằng dấu phẩy (`'-transDate,createdAt'`).

## 8. Quy tắc Kiểm thử & Báo cáo Chất lượng
Khi có thay đổi logic trong module này, bắt buộc phải:
1. Kiểm tra typing API: `bun run type:check` (trong thư mục API)
2. Chạy CI local: `bun run check:ci` (trong thư mục API)
3. Chạy unit tests Controller, Facade Service & Exception Filter API:
   - `bunx jest src/kgara-api-core/controllers/garage-cashflow.controller.spec.ts`
   - `bunx jest src/kgara-api-core/services/garage-cashflow.service.spec.ts`
   - `bunx jest src/common/filters/all-exceptions.filter.spec.ts`
4. Kiểm tra typing Web: `bunx tsc --noEmit` (trong thư mục Web)
5. Chạy unit tests Web:
   - `bunx vitest run src/modules/garage/pages/__tests__/GarageCashflowPage.test.tsx`
   - `bunx vitest run src/modules/garage/components/organisms/garage-cashflow-table/GarageCashflowTable.test.tsx`
   - `bunx vitest run src/modules/garage/components/organisms/garage-cashflow-drawer/GarageCashflowDrawer.test.tsx`
   - `bunx vitest run src/modules/garage/components/organisms/garage-cashflow-list/GarageCashflowList.test.tsx`

## Frontend Architecture & Routing (`/garage-cashflow`)
- Trang **Thu chi garage** (`GarageCashflowPage`) là một trang độc lập (`/garage-cashflow`), được bảo vệ bằng RBAC `useHasPermission(ErpResource.GARAGE_CASHFLOW, ErpAction.READ)` (nếu không có quyền sẽ hiển thị `<Forbidden />`).
- Gồm **3 Tab Điều Hướng Độc Lập** (đồng bộ qua URL query `?tab=...`):
  1. `tab=dashboard`: **Tổng quan** (`GarageCashflowDashboard`) - Thống kê KPI thu chi, biểu đồ và phân tích dòng tiền thực tế.
  2. `tab=vouchers`: **Phiếu thu chi** (`GarageCashflowList` với `tabKey="vouchers"`) - Quản lý các phiếu thu chi thực tế:
     - `ACTUAL_IN`: Phiếu thu thực tế (`voucher_type = 'RECEIPT'` và `payment_status` KHÔNG PHẢI `EXPECTED` hay `CANCELLED`).
     - `ACTUAL_OUT`: Phiếu chi thực tế (`voucher_type = 'PAYMENT'` và `payment_status = 'PAID'` hoặc `NULL`).
  3. `tab=forecast`: **Dự thu chi** (`GarageCashflowList` với `tabKey="forecast"`) - Quản lý các phiếu dự kiến:
     - `EXPECTED_IN`: Dự thu (`voucher_type = 'RECEIPT'` và `payment_status = 'EXPECTED'`).
     - `PLANNED_OUT`: Dự chi (`voucher_type = 'PAYMENT'` và `payment_status IN ('PENDING', 'APPROVED')`).
  - Cả 2 tab danh sách đều sử dụng chung `GarageCashflowList` và `GarageCashflowTable` với `tableId` động (`garage-cashflow-list` vs `garage-cashflow-forecast-list`), cột và tóm tắt tổng (Subtotal / Grand Total) được gắn nhãn tương ứng (Thu thực tế / Chi thực tế vs Dự thu / Dự chi).
- Trong thanh menu điều hướng (Sidebar Nav & `useNavItems`), menu **"Thu chi garage"** (icon `Wallet`) được đặt **nằm phía trên "Phiếu dịch vụ"** (`garage-cases`).
- Tab "Thu chi xưởng" trong `GarageDebts` (`/garage-debts`) đã được gỡ bỏ hoàn toàn; `GarageDebts` chỉ còn 3 tab: `Tổng quan`, `Phải thu`, `Phải trả`.

## Liên kết với Công nợ Garage (`garage-debts`)
- Dòng `kgara_case_settlements.settlement_type = 'PAYMENT'` (sinh từ phiếu chi/cấn trừ phải trả) là nguồn "Đã chi" của tab Tổng quan và tab Phải trả ở `/garage-debts` (xem `garage-customers/SKILL.md` mục 8.1-8.2). Chỉ `RECEIPT` được cộng vào `kgara_cases.tien_da_thanh_toan`. `payer_type` của PAYMENT hiện đều là `KH`, không dùng để lọc.

## Cảnh báo phiếu trùng khi tạo/sửa phiếu thu chi (duplicate-check)
- **API**: `GET /api/v1/greenway/cashflow-vouchers/duplicate-check?amount=&transDate=&caseId=&licensePlate=&excludeId=`, quyền `GARAGE_CASHFLOW:CREATE` **hoặc** `UPDATE` (`@RequireAnyPermissions`). Chỉ đọc, không ghi DB, không migration.
- **Engine**: `services/engines/garage-cashflow-duplicate.engine.ts` (`GarageCashflowDuplicateEngine`), facade `GarageCashflowService.findPotentialDuplicates`. Provider khai báo trong `kgara-api-core.module.ts`.
- **Quy tắc** (số tiền phải bằng đúng, không phân biệt Thu/Chi):
  - `nearbyDate`: `trans_date` lệch ≤ 7 ngày so với ngày nhập.
  - `sameCase`: cùng `case_id`, không giới hạn ngày (chỉ chạy khi có `caseId`).
  - `samePlate`: cùng biển số (chuẩn hóa bỏ ký tự không phải chữ/số, in hoa; so với `COALESCE(license_plate, case.bienSoXe)`), không giới hạn ngày.
  - Mỗi nhóm trả `{ items (tối đa 5, mới nhất trước), total }`. `excludeId` loại chính phiếu đang sửa.
- **Web**: `useGarageCashflowDuplicateGuard` (trong `garage-cashflow-drawer/`) gọi check trước khi lưu. Có trùng thì mở `ConfirmModal` (`danger={false}`) với nội dung `GarageCashflowDuplicateWarning` (molecule). Không trùng hoặc check lỗi (fail-open) thì lưu ngay.
  - Tạo mới: luôn check khi `amount > 0`. Sửa: chỉ check khi đổi `amount`, `transDate`, `caseId` hoặc biển số.
  - i18n: namespace `garage:cashflowDuplicate.*` trong `modules/garage/locales/{vi,en}.ts`. `useT` không nội suy nên component tự `.replace("{{x}}")`.
- **Test**: `garage-cashflow-duplicate.engine.spec.ts`, `GarageCashflowDuplicateWarning.test.tsx`, `useGarageCashflowDuplicateGuard.test.tsx`, nhóm "duplicate warning" trong `GarageCashflowDrawer.test.tsx`.

## Nguồn dữ liệu cho báo cáo Garage theo kỳ (cập nhật 2026-10-16)
- `kgara_cashflow_vouchers` là nguồn của sheet **Thu chi trong kỳ** và KPI **Đã thu / Đã chi** trên Dashboard xuất Excel tab Tổng quan (`GaragePeriodReportQueries.loadVouchers`, lọc `trans_date` trong kỳ, sắp tăng dần). `voucher_type`: `RECEIPT` = thu, `PAYMENT` = chi.
- Bảng **không có cột chi nhánh**: lọc chi nhánh qua `case_id` → `kgara_cases.branch_external_id` (giữ phiếu không gắn phiếu dịch vụ và phiếu của phiếu dịch vụ chưa có chi nhánh).
- Số liệu thực tế tại `erp_greenway_production` (2026-10-16): 289 phiếu (207 `RECEIPT`, 82 `PAYMENT`); `payment_content` hầu hết trống (249/289) nên sheet để trống cột Nội dung khi chưa phân loại.

## 9. Xuất Excel Thu Chi Garage (Export Background & Drawer 2-cột)
- **Kiến trúc Split-Button & Dropdown**:
  - Main button góc trên phải bảng `[ + Tạo phiếu mới | v ]`. Nút chính tạo phiếu mới, nút mũi tên chevron bên phải mở dropdown menu có nhóm `THAO TÁC` -> `Xuất Excel` (icon `FileSpreadsheet` xanh lá).
- **Drawer Xuất Excel 2-cột (`GarageCashflowExportDrawer`)**:
  - `layout="2-columns"`, `size="lg"`, kế thừa trải nghiệm chuẩn mực từ `cashflow?tab=bank`.
  - **Cột trái**: `GarageCashflowExportColumnSelector` (chọn cột động, gập/mở 3 nhóm: Thông tin chứng từ gồm Người tạo, Người cập nhật, Ngày tạo, Ngày cập nhật; Phát sinh & Thanh toán; Đối tác & Dịch vụ liên quan) + Bảng lịch sử xuất file 6 cột trong 24h kèm nút tải xuống, thời gian hết hạn và progress.
  - **Cột phải**: `GarageCashflowExportConditionSection` (hỗ trợ 2 chế độ radio card: `Theo kỳ` Tuần/Tháng/Quý/Tùy chỉnh ngày và `Theo filter hiện tại` với tóm tắt `GarageCashflowExportFilterPreview`, Combobox Tài khoản ngân hàng và Loại giao dịch).
  - **Cơ chế Auto-Download on Ready**: Tự động kích hoạt tải tệp XLSX về máy người dùng ngay khi job hoàn tất (thông qua SSE stream và fast polling 1.5s), không yêu cầu bấm tải thủ công.
- **Backend Export Job Runner & Template Excel (`exceljs`)**:
  - **Controller**: `GarageCashflowExportController` (`/api/v1/greenway/cashflow-vouchers/export/excel`), quyền `GARAGE_CASHFLOW:READ`.
    - `POST /background`: Khởi tạo job xuất ngầm với `GarageCashflowExportDto` (hỗ trợ `periodType: 'week' | 'month' | 'quarter' | 'year' | 'custom'`, `week`, `period`, `quarter`, `dateFrom`, `dateTo`, `accountId`, `voucherType`).
    - `GET /background/history`: Lấy lịch sử xuất file theo `userId`.
    - `GET /background/:jobId/download`: Tải file XLSX nhị phân.
    - `Sse /progress/stream`: Luồng SSE báo cáo tiến độ.
  - **Runner**: `cashflowRunner` trong `GarageExportJobsService` (kế thừa `ExportJobRunner`, processId `garage-cashflow-xlsx-export`).
  - **Builder**: `GarageCashflowExcelBuilder` tạo file Excel chuẩn:
    - Dòng 1: `TỔNG CỘNG (SUM)` với công thức `=SUM(...)`.
    - Dòng 2: `TỔNG THEO BỘ LỌC (SUBTOTAL)` với công thức `=SUBTOTAL(9, ...)`.
    - Dòng 4: Header Slate 700 (`#334155`), chữ trắng in đậm, freeze dòng đầu.
    - Dòng 5+: Dữ liệu phiếu thu chi kèm các cột `updatedBy`, `updatedAt`, định dạng số tiền `#,##0` và ngày tháng `dd/mm/yyyy`.

## Quy tắc phiếu chi: Trừ công nợ, Ghi garage-opex, Khóa trạng thái (cập nhật 2026-10-17)
Nguồn quy tắc: `helpers/garage-cashflow-payment-rules.ts` (có spec). Áp dụng trong `GarageCashflowTransactionService` (create/update/delete, cùng transaction).
- **Trừ công nợ garage** (`isDebtOffsetPayment`): phiếu `PAYMENT` + `payment_status = 'PAID'` + nội dung khác `4. HHBH`, `8. Vật tư tiêu hao`. Chỉ khi đó mới có dòng `kgara_case_settlements.settlement_type = 'PAYMENT'` (nguồn "Đã chi" của `/garage-debts`). Phiếu thu (`RECEIPT`) luôn có settlement. Đổi trạng thái/nội dung sẽ tạo hoặc gỡ settlement tương ứng.
- **Ghi garage-opex** (`isRecordedToOpex`): phiếu `PAYMENT` nội dung 4/8 ở trạng thái `APPROVED` hoặc `PAID`. `helpers/garage-cashflow-opex-sync.helper.ts` upsert 1 dòng `kgara_operating_expenses` theo `source_cashflow_voucher_id` (kỳ = tháng của `trans_date`), gỡ dòng khi không còn đủ điều kiện hoặc khi xóa phiếu. Map (cập nhật 2026-10-17): `4. HHBH` → `HHBH` (vào bucket `selling` của `getSummaryByPeriod`, hiện ở **mục 4.2 HHBH** trong mục IV "Chi phí bán hàng" của P&L, không ghi %); `8. Vật tư tiêu hao` → `VAT_TU_TIEU_HAO` (nhóm COGS, vào `directCost`, hiện ở mục II "Chi phí (Giá vốn)"). Migration `20261017120000-RemapCashflowOpexCategories` chuyển các dòng cũ có nguồn phiếu. Phiếu `PENDING` chưa ghi.
- **Khóa**: phiếu chi đã `PAID` không đổi được `paymentStatus` và `voucherType` (`BadRequestException` ở `updateVoucher`).
- Migration: `20261017100000-AddSourceCashflowVoucherToKgaraOperatingExpenses` (cột `source_cashflow_voucher_id`, FK `ON DELETE CASCADE`), `20261017101000-RouteGarageCashflowPaymentVouchers` (xóa settlement PAYMENT không đủ điều kiện, backfill dòng opex; `down()` không khôi phục settlement đã xóa).

### Phiếu chi "9. Phụ tùng / vật tư" để clear công nợ (cập nhật 2026-10-21)

- Nội dung `9. Phụ tùng / vật tư` KHÔNG nằm trong `OPEX_ROUTED_PAYMENT_CONTENTS` nên phiếu chi PAID với nội dung này **trừ công nợ** của vụ việc (tạo `kgara_case_settlements` PAYMENT), không ghi garage-opex.
- Khi tạo qua `GarageCashflowTransactionService.createVoucher` với `caseId`, phải đúng số phiếu (`so_chung_tu`) — xem [mục Join Lợi nhuận gộp trong garage-cases](../garage-cases/SKILL.md).

## 10. Chuẩn Hóa Giao Diện Web (Cập nhật 2026-10-17)
- **Toolbar Combobox Dropdown**: Tích hợp `GarageViewModeCombobox` (kế thừa `ViewModeCombobox`) vào `customActionsNode` của `SpreadsheetPageTemplate`:
  - **Tầng 1 (Filter Group - Loại phiếu)**: `Tất cả` (`ALL`), `Phiếu thu (Tiền vào)` (`RECEIPT`), `Phiếu chi (Tiền ra)` (`PAYMENT`). Tự động đồng bộ với `tableHook.columnFilters['voucherType']`.
  - **Tầng 2 (Chế độ xem cột - View Presets)**: `Tổng quan` (`overview`), `Đối soát` (`reconciliation`), `Đầy đủ` (`all_columns`), lưu cấu hình vào `useUserPreferencesStore` (`garage-cashflow-column-views`).

## 11. Tab Tổng Quan Thu Chi Xưởng (Dashboard Tab & Atomic Design - Cập nhật 2026-10-17)
- **Định tuyến & Keep-Alive Tab Switching**:
  - Mặc định truy cập `/garage-cashflow` render `GarageCashflowTab` (Layer 3 Organism), tự động đồng bộ query param hai chiều `?tab=dashboard` (URL gắn `?tab=dashboard`, tương tự `/cashflow`).
  - Gồm 2 Top Tabs: **"Tổng quan"** (`dashboard`) và **"Danh sách phiếu thu chi"** (`vouchers`).
  - Cơ chế **Keep-Alive DOM**: Sử dụng `mountedViewsRef.current` và toggling qua CSS `className={currentTabKey === ... ? "..." : "hidden"}`, đảm bảo không mất state lọc/bảng khi chuyển đổi qua lại giữa Dashboard và Danh sách phiếu.
- **Cấu trúc Atomic Design 5 tầng (`/erp-ui-structure`, 100% file < 180 LoC)**:
  - **L1 Atoms**: `cashflow-kpi-badge` (`CashflowKpiBadge.tsx`, 35 LoC)
  - **L2 Molecules**:
    - `cashflow-legend-item` (`CashflowLegendItem.tsx`, 18 LoC)
    - `cashflow-top-row` (`CashflowTopRow.tsx`, 70 LoC)
  - **L3 Organisms**:
    - `garage-cashflow-kpi-cards` (`GarageCashflowKpiCards.tsx`, 102 LoC) - 3 thẻ KPI: Tiền vào (Thu - Emerald), Tiền ra (Chi - Orange), Dòng tiền ròng (Net).
    - `garage-cashflow-trend-panel` (`GarageCashflowTrendPanel.tsx`, 67 LoC) - Biểu đồ cột thu chi theo tháng.
    - `garage-cashflow-breakdown-panels` (`GarageCashflowBreakdownPanels.tsx`, 139 LoC) - 2 panels phân bổ theo Phương thức thanh toán và Nội dung thanh toán.
    - `garage-cashflow-top-txns-table` (`GarageCashflowTopTxnsTable.tsx`, 87 LoC) - Bảng Top 5 giao dịch thu lớn nhất và chi lớn nhất, tích hợp click mở Drawer.
    - `garage-cashflow-dashboard` (`GarageCashflowDashboard.tsx`, 120 LoC; hook 97 LoC) - Organism bọc `DashboardTemplate`, gỡ bỏ hoàn toàn Filter Panel (tối ưu hóa không gian hiển thị và trải nghiệm người dùng, tự động query theo chi nhánh `selectedBranchId`). Trang bị cụm nút chuẩn gồm Split Button **Xuất Excel** (tích hợp `GarageCashflowExportDrawer`) và nút **Tải lại (Reload)** đồng bộ với tab Sổ quỹ.
    - `garage-cashflow-tab` (`GarageCashflowTab.tsx`, 51 LoC; hook 74 LoC) - Bộ điều hướng giữ trạng thái 2 views.
  - **L4 Templates**: `DashboardTemplate` (khung chuẩn hoá của ERP Web).
  - **L5 Pages**: `GarageCashflowPage` (`GarageCashflowPage.tsx`, 23 LoC) - Entry point phân quyền RBAC `GARAGE_CASHFLOW:READ`.
- **No Blue Mandate**: 0 instance class `blue-`, dùng Emerald (`#059669`) cho Tiền vào, Orange (`#ea580c`) cho Tiền ra, Amber/Slate/Zinc cho các badges và borders.
- **Đa ngôn ngữ & Co-located Tests**: 100% chuỗi dùng i18n (`garageVi.cashflow.*`, `garageEn.cashflow.*`), 11 test suites co-located Vitest (39 tests) PASS 100%.

## 12. Dashboard Engine & Cơ Chế Lọc Chi Nhánh (`GarageCashflowDashboardEngine`)
- **Vị trí file**: `src/kgara-api-core/services/engines/garage-cashflow-dashboard.engine.ts`
- **Logic Lọc Chi Nhánh (`branchId`)**:
  - Giao diện `GarageBranchSelector` gửi `branchId` là `b.externalId` (ví dụ `0b4d6d3a-55df-492b-abaf-377d84b61d05` hoặc `CN1`).
  - Trong `applyBaseFilters`, engine thực hiện:
    ```typescript
    qb.leftJoin('v.case', 'c');
    qb.leftJoin(KgaraBranch, 'b', 'b.external_id = c.branch_external_id');
    qb.andWhere(
      '(c.branch_external_id = :branchId OR CAST(b.id AS TEXT) = :branchId OR b.name = :branchId OR b.code = :branchId)',
      { branchId },
    );
    ```
  - ⚠️ **Cấm dùng `c.branchName`**: Entity `KgaraCase` chỉ chứa cột `branch_external_id` (property `branchExternalId`), hoàn toàn không có cột `branchName` hay `branchname`. Truy vấn qua `c.branchName` sẽ gây lỗi Postgres 500: `column c.branchname does not exist`.
  - Bỏ qua lọc khi `branchId` là rỗng hoặc `'ALL'`.
- **Nguyên tắc bảo toàn bộ lọc (`andWhere` vs `where`)**:
  - Tại các hàm `getMethodBreakdown`, `getContentBreakdown` và `getTopTransactions`, điều kiện loại phiếu `v.voucher_type = :type` **BẮT BUỘC phải dùng `qb.andWhere(...)`**.
  - Tuyệt đối không dùng `qb.where(...)` sau khi đã gọi `applyBaseFilters`, vì `where()` của TypeORM sẽ xóa sạch toàn bộ các điều kiện lọc trước đó (`dateFrom`, `dateTo`, `paymentMethod`, `paymentContent`, `branchId`).

## 13. Cơ Chế Bơm Hoa Hồng P&L Tự Động & Trạng Thái "Dự Chi" (Cập nhật 2026-10-18)
- **Tách biệt hoa hồng**: Phân rã `4. HHBH` thành `5. HH Bán hàng` (`HOA_HONG_SALE`) và đổi `6. HH Thưởng` thành `6. HH Xưởng` (`HOA_HONG_DV`).
- **5 Cột P&L Commission trong `kgara_cashflow_vouchers`**:
  - `is_auto_commission` (boolean, default false): Đánh dấu phiếu sinh tự động từ P&L.
  - `pnl_period_year` (int, nullable), `pnl_period_month` (int, nullable): Kỳ P&L gốc.
  - `pnl_commission_type` (varchar 50, nullable): `'HOA_HONG_SALE'` hoặc `'HOA_HONG_DV'`.
  - `pnl_commission_anchor_id` (uuid, nullable): ID phiếu `PAID` gốc làm mốc khi phát sinh chênh lệch (delta).
- **Ngày Cashflow mặc định (`trans_date`)**: Tính vào **ngày 10 tháng sau** (`nextMonthYear-nextMonth-10`) của kỳ $T$.
- **Trạng thái "Dự chi" đối ứng với "Dự thu"**:
  - `paymentStatus = 'PENDING'` hiển thị trên UI bảng, bộ lọc, thẻ KPI, Drawer và file Excel xuất ra dưới nhãn **"Dự chi"** (Badge Amber).
  - Khóa số tiền khi phiếu đã chuyển sang `PAID` (Đã chi). Nếu P&L tăng thêm, hệ thống tự động sinh thêm phiếu delta ở trạng thái **Dự chi** (`PENDING`).
- **Settlement Guard**: Cấm cấn trừ công nợ phiếu dịch vụ đối với tất cả các phiếu có nội dung hoa hồng (`isCommissionContent`).


## 14. Sổ quỹ xưởng qua Garage Hub & Phân loại dòng tiền (cập nhật 2026-10-18)
- **Nguồn định nghĩa duy nhất**: `helpers/garage-ledger-classifier.ts` → `classifyVoucher(v)` trả `LedgerCategory`:

| Loại phiếu | paymentStatus | Nhóm | Vào tổng |
|---|---|---|---|
| RECEIPT | `EXPECTED` | `EXPECTED_IN` (Dự thu) | Dự thu |
| RECEIPT | khác `EXPECTED`/`CANCELLED` (kể cả `PAID`, `null`) | `ACTUAL_IN` (Thực thu) | Đã thu |
| PAYMENT | `PAID` hoặc `null` (phiếu cũ) | `ACTUAL_OUT` (Thực chi) | Đã chi |
| PAYMENT | `PENDING` / `APPROVED` | `PLANNED_OUT` (Dự chi) | Dự chi — **không** cộng vào Đã chi |
| bất kỳ | `CANCELLED` | `null` | Loại khỏi mọi tổng và danh sách |

- **Dòng tiền ròng** = Thực thu − Thực chi (không tính dự thu/dự chi).
- **Hub là cổng đọc sổ quỹ**: `GarageHubService.getPeriodLedger(from, to, branchId)` → `GaragePeriodLedgerHandler.loadLedger` (truy vấn qua `GaragePeriodReportQueries.loadVouchers`, phân loại, cộng tổng `summarizeLedger`). Export Excel theo kỳ (`GaragePeriodReportService`) lấy phiếu kỳ hiện tại và kỳ trước qua Hub; builder (summary, series, cards, chart, sheet Thu chi) chỉ đọc `category`, không tự lọc `type`.
- **Dashboard Engine web** (`GarageCashflowDashboardEngine`): KPI `totalIn/totalOut` và trend 6 tháng dùng cùng điều kiện SQL (`ACTUAL_IN_SQL`, `ACTUAL_OUT_SQL`) — thay đổi so với trước: `totalOut` không còn gồm phiếu chi Chờ duyệt/Đã duyệt, `totalIn` loại phiếu đã hủy. Breakdown theo nội dung và danh sách top giao dịch chưa đổi.
- **Excel sheet `Thu chi trong kỳ`**: 4 cột tiền tách theo nhóm (Thu, Dự thu, Chi, Dự chi) và cột `Trạng thái` (Thực tế / Dự thu / Dự chi (Chờ duyệt|Đã duyệt)); mỗi phiếu chỉ rơi vào đúng một cột tiền.
- **Excel Dashboard `Báo cáo`**: thẻ Thu chi có 5 thẻ (ĐÃ THU, DỰ THU, ĐÃ CHI, DỰ CHI, DÒNG TIỀN RÒNG); chart thu chi có 5 chuỗi (Thu, Dự thu, Chi, Dự chi, Dòng tiền ròng).
- Test: `helpers/garage-ledger-classifier.spec.ts`, `hub/handlers/garage-period-ledger.handler.spec.ts`, `helpers/garage-period-summary.builder.spec.ts`, `helpers/garage-period-series.helper.spec.ts`.
- **Plan v2 (2026-10-18)**: `Dự chi` = `PENDING` + `APPROVED` ở mọi nơi (thẻ KPI web `pendingOut*`, `PLANNED_OUT_SQL`, Excel báo cáo kỳ, Excel danh sách Thu chi). `isReceiptSettled` loại `CANCELLED`, nên phiếu thu đã hủy không tạo settlement.
- **Excel danh sách Thu chi** (`GarageCashflowExcelBuilder`): cột Thu, Dự thu, Chi, Dự chi; chọn Thu/Chi thì tự kèm Dự thu/Dự chi. Nhãn Trạng thái: Đã thu, Dự thu, Đã chi, Dự chi (Chờ duyệt | Đã duyệt), Đã hủy. Phiếu chi không có trạng thái (phiếu cũ) hiện "Đã chi" (trước đây để trống). Phân loại dùng trực tiếp `classifyVoucher`, không gọi Hub (danh sách lọc theo bộ lọc người dùng).
- **Plan v3 (2026-10-18)**: cột Dự thu/Dự chi trong Excel (sheet `Thu chi trong kỳ`, Excel danh sách Thu chi, Bảng kê phiếu dịch vụ) tô nền amber (`applyForecastColumnStyle` trong `helpers/kgara-excel-column-styles.helper.ts`, re-export qua `kgara-excel-style.helper.ts`) để phân biệt với cột thực tế. Dự thu thực tế là phiếu tự sinh `is_auto_expected`.
- **Đồng bộ Dự thu khi thu một phần**: sau khi tạo, sửa hoặc xóa phiếu gắn phiếu dịch vụ, `GarageCashflowTransactionService` gọi `GarageHubService.handleCaseReceiptChanged(caseId)` (sau commit, lỗi chỉ log). Nếu case đang Hoàn tất, phiếu Dự thu được đặt bằng `max(0, tien_con_phai_thanh_toan)` của case: thu 8tr trên dự thu 10tr thì còn 2tr; về 0 thì phiếu chuyển `CANCELLED`.
- **Phiếu tự sinh đã Đã thu/Đã duyệt không còn chặn sinh Dự thu**: `GarageCaseForecastService` chỉ cập nhật phiếu `EXPECTED`/`CANCELLED` mới nhất; phần còn lại tạo phiếu mới.
- Lưu ý: nếu người dùng tự sửa số tiền phiếu Dự thu mà vẫn để trạng thái Dự thu, lần đồng bộ kế tiếp sẽ đặt lại theo còn phải thu.

## Thu chi v2 song song (2026-11-17)
- Từ 2026-12-16 (plan `v2-standalone-garage`): V1 và V2 độc lập. Phiếu nhập ở V1 chỉ ghi bảng V1, không chiếu sang V2; phiếu nhập ở V2 không mirror về V1. Đã gỡ cổng `GARAGE_LEDGER_PROJECTOR`, `GARAGE_OPEX_PROJECTOR` và các lời gọi ở V1. V2 có bản quy tắc riêng (`cashflow-garage/rules/`); đổi danh mục, luật ở đây thì sửa cả bản V2 nếu muốn giống nhau.
- Quy tắc trừ nợ giữ như V1 (`shouldHaveSettlement`): thu trừ nợ trừ EXPECTED/CANCELLED; chi chỉ khi PAID và không thuộc opex/hoa hồng. Chi tiết: skill `debts-flow-garage`.

## Quy tắc "đã thu = RECEIPT-only" và số ròng (cập nhật 2026-11-19)

- Đã thu của phiếu = tổng settlement `RECEIPT` nếu phiếu có ít nhất một RECEIPT; chỉ có `PAYMENT` hoặc không có settlement thì giữ `tien_da_thanh_toan` đã lưu (Kgara báo). Dùng `hasReceiptSettlement` / `computeCaseRemaining` (`kgara-case-remaining.helper.ts`), tham số `hasReceipt`. Không dùng `settlements.length > 0` hay `setInfo !== undefined` để chọn nguồn đã thu.
- Còn phải thu = max(0, số ròng − đã thu). Số ròng của entity đã lưu lấy bằng `resolveStoredNetPayable`, không dùng `extractNetPayableAmount` trên entity (chỉ dùng trên payload Kgara).
- V1 (`kgara-case-list-query`, `kgara-customer-cases-detail`, sheet xuất) và V2 (`cases-garage`: `CaseSettlementSums.hasReceipt`) cùng quy tắc.

## Thông tin thanh toán và mã QR của phiếu (KINDU-2096, 2026-11-26)

- **DB**: `kgara_cashflow_vouchers` có 6 cột nullable `qr_company_account_id` (uuid), `qr_bank_bin` varchar(10), `qr_bank_code` varchar(50), `qr_account_number` varchar(50), `qr_account_name` varchar(255), `qr_transfer_content` varchar(255). Migration `20261126233000-add-payment-qr-kgara-cashflow-vouchers.ts` (`ADD/DROP COLUMN IF EXISTS`, không backfill). Không có cột số tiền QR: số tiền QR luôn bằng `amount` của phiếu.
- **DTO**: `GarageCashflowQrFieldsDto` (`dto/garage-cashflow-qr.dto.ts`) là lớp cha của `CreateKgaraCashflowVoucherDto`/`UpdateKgaraCashflowVoucherDto`. Mọi field optional, gửi `null` để xóa; `@TrimToNull` cắt khoảng trắng hai đầu và đổi chuỗi rỗng thành `null` trước validator. Validate khớp `transfer-qr-core` phía web: `qrBankBin` 6 chữ số, `qrAccountNumber` 1-19 ký tự chữ/số, `qrCompanyAccountId` UUID; sai trả 400.
- **Service**: `pickVoucherQrFields(dto)` (`helpers/garage-cashflow-qr.helper.ts`) chỉ giữ key được gửi, trim, chuỗi rỗng thành `null`; dùng ở `createVoucher` và `updateVoucher` (merge), nên PUT một phần không ghi đè field không gửi.
- **Response**: `toKgaraCashflowVoucherResponse` liệt kê field tường minh; thêm field mới cho phiếu phải thêm vào `KgaraCashflowVoucherResponseDto` và mapper, nếu không web không nhận được (list, create, update đều đi qua mapper). Spec: `dto/garage-cashflow-response.mapper.spec.ts`.
- **Web**: drawer chỉ sửa được thông tin thanh toán ở chế độ EDIT; giá trị ghi vào `formData` và lưu cùng phiếu. In phiếu (footer drawer hoặc menu dòng) tự dựng VietQR từ thông tin đã lưu; phiếu thu cũ chưa lưu dùng tài khoản công ty đầu tiên, phiếu chi chưa lưu in không có QR. Chi tiết UI: skill web `garage-dashboard` mục D.
- **Kiểm thử**: smoke `bun run test:smoke:garage-cashflow-qr` (12 kiểm tra, từ 2026-12-16 chạy trên API V2 `/api/v2/cashflow-garage/vouchers`) và E2E web `bun run e2e:garage-cashflow-qr` (19 kiểm tra). Tab "Phiếu thu chi" chỉ hiện phiếu thực thu/chi; phiếu `PENDING` chỉ thấy khi `tab=all`.

## Luật phiếu theo loại, đối tác và quá hạn (2026-11-28, dùng chung v1 và v2)

Nằm ở `src/kgara-api-core/helpers/`; web có bản sao ở `modules/garage/utils/` (đổi một bên phải đổi cả hai và hai bảng test).

- **Danh mục** (`garage-cashflow-catalog.ts`): nội dung theo loại phiếu, phương thức (có `Chuyển khoản khác`, settlement `BANK_TRANSFER`), danh sách nội dung cần phiếu dịch vụ (1, 3, 8; kế toán đổi tại hằng này).
  - Thu: 1, 2, 3, `8. Cấn trừ`, 12, 13. Chi: 4, 5, 6, 7, `8. Cấn trừ`, 9, 10, 11, 13. `Dự thu hoàn tất phiếu dịch vụ` chỉ hợp lệ cho phiếu thu `EXPECTED`.
  - Nhãn cũ `8. Vật tư tiêu hao`, `6. HH Thưởng` giữ được khi không đổi loại và nội dung.
- **Luật** (`garage-cashflow-voucher-rules.ts`, kiểm trên trạng thái sau merge, trả 400): R1 số tiền > 0 (phiếu `CANCELLED` bỏ qua mọi luật); R2 phiếu đã thu/chi (`PAID`, phiếu thu `null`) phải có phương thức và nội dung; R3 nội dung đúng loại khi tạo hoặc đổi loại/nội dung/trạng thái, phương thức trong danh sách khi tạo hoặc đổi phương thức; R4 nội dung cần phiếu dịch vụ mà không có thì bắt buộc ghi chú lý do.
- Hệ quả R2: phiếu cũ trống nội dung phải chọn nội dung ở lần sửa kế tiếp. Phiếu hệ thống tự sinh ghi thẳng repository nên không qua luật.
- **Đối tác** (`garage-cashflow-partner.ts`): chỉ phiếu THU fallback tên khách của phiếu dịch vụ (tạo, hiển thị, lọc, export). Phiếu chi nhập tay. PUT: không gửi field = giữ nguyên, `null` = xóa. Sắp xếp theo đối tác và ô tìm kiếm chung không đổi.
- **Quá hạn** (`garage-cashflow-overdue.helper.ts`): số ngày = hôm nay (giờ VN) trừ `trans_date`, chỉ áp cho thu `EXPECTED` và chi `PENDING`/`APPROVED`. Nhóm `NOT_DUE` (<= 0), `D1_30`, `D31_90`, `D90_PLUS`; v1 lọc bằng `column_filters.overdueDays` (list, tổng, tùy chọn cột, export).
- Breakdown theo phương thức của `GET dashboard` suy từ `erp_bank_transaction_id`, không tách `Chuyển khoản khác`.

## Gắn sao kê và cấn trừ HĐ cho phiếu thu (2026-12-07, KINDU-3522)
Quy trình đối chiếu sao kê với phiếu thu và HĐ nằm ở skill `debts-flow-garage` (mục "Dọn phiếu thu"). Quy tắc nghiệp vụ: một giao dịch sao kê chỉ gắn một phiếu thu và cấn trừ không vượt số tiền sao kê hay tổng HĐ; dòng "Chuyển vốn nội bộ" không phải tiền khách trả; nội dung "3. BH thanh toán" ↔ `payer_type = BH`, "1. KH thanh toán" ↔ `KH`.

## Đối soát trên web (2026-12-31, KINDU-7013)

Từ 2027-01-01 (KINDU-7104) đây là cách đối soát duy nhất trên giao diện; file Excel để điền đã bỏ. Ghi và hoàn tác dùng chung `ReconciliationGarageApplyService`.

- **Route** (`ReconciliationGarageWebController`, base `api/v2/cashflow-garage/reconciliation/web-sessions`): `POST` `{dateFrom,dateTo}` hoặc `{caseIds}` mở phiên (còn phiên cùng phạm vi của người đó thì trả lại), `GET :id`, `PUT :id/draft {version, rows}`, `POST :id/refresh {version}`, `POST :id/preview {version}`. Ghi, bỏ, hoàn tác dùng `:batchId/apply|discard|revert` như file.
- **Ghi chú riêng `memo`** (2027-01-01, KINDU-7054): khóa trong `draft` jsonb, tối đa 1.000 ký tự, không migration. `draftToWorkRows` bỏ nó nên không vào phiếu; `removeApplied` giữ lại sau khi ghi; `rebaseDraft` chuyển theo khoản. Nháp chỉ có ghi chú thì mở phiên vẫn lấy số liệu mới.
- **Lưu ở** `reconciliation_batches_garage`: phiên là lô `EXPORT` có `channel = 'WEB'`, `draft` (jsonb), `draft_version` (migration `20261231110000`). Không có file. Lịch sử trả `channel` (lô hoàn tác theo kênh của lô gốc), ẩn phiên, lô web chưa áp và lần chỉ tải file.
- **Đang điền dở**: `GET web-sessions` trả các phiên của chính người gọi còn ô đã điền, tối đa 50, bỏ phiên của phiếu đã xóa; không đọc `snapshot`.
- **Chứng từ cả năm**: `sourcePeriod` lấy hóa đơn, sao kê từ 01/10 năm trước của ngày đầu kỳ đến 31/12 năm của ngày cuối kỳ. Phần phiếu ngoài kỳ đã dùng trả ở `outsideUsed`, `outsideBy`; `calculateWork` và bước Kiểm tra đều trừ. Phiên cũ giữ số liệu theo kỳ thì lần mở đầu tự lấy lại, giữ nháp.
- **Đổi, gỡ liên kết**: `LINK_CHANGE`, `LINK_REMOVE` (`reconciliation-garage-link-detach.service.ts`), cùng transaction với phiếu mới, cần UPDATE. Liên kết bị đổi sau lúc xem trước thì không ghi. Hoàn tác gắn lại liên kết cũ, chứng từ cũ không đủ tiền thì chặn và báo mã.
- **Giới hạn**: 2.000 phiếu mỗi kỳ (`WEB_MAX_CASES`), 10.000 dòng mỗi sheet nguồn. Đo trên `erp_demo`: cả năm 2026 (705 phiếu, 7.558 chứng từ) lấy số liệu khoảng 1,3 giây, 3,7 MB.
- **Nháp**: `helpers/reconciliation-garage-web-draft.rules.ts`. Hàng nháp khóa theo id phiếu, khoản nợ, chứng từ, không theo số thứ tự; hàng thêm có id `new:<uuid>`. Ghi có điều kiện `draft_version`, sai thì 409. Làm mới giữ ô đã điền; ô không còn chỗ chuyển thành hàng thêm và liệt kê ở `moved`. Áp xong `clearAppliedDraft` chỉ bỏ các ô đã ghi và tăng version.
- **Một nguồn cột và số**: `helpers/reconciliation-garage-work-lines.helper.ts` dựng dữ liệu sáu sheet, cả Excel (`-work-sheets`) và web (`-web-view`) gọi. Thêm hoặc đổi cột thì sửa ở đây.
- **Quyền**: đọc cần `GARAGE_CASHFLOW:READ`, lưu nháp và kiểm tra cần `CREATE`; chỉ chủ phiên mở được (403). Quyền hóa đơn, sao kê, sổ quỹ kiểm lại mỗi lần mở.
- **Mã thu chi chỉ xem**: máy chủ chưa hỗ trợ gắn phiếu thu chi có sẵn vào hạng mục, giống file Excel.
- **Kiểm tra**: `bunx jest src/v2/modules/cashflow-garage/reconciliation`; smoke `node test/smoke/garage-web-reconciliation.smoke.mjs` (chỉ ghi nháp); E2E `garage-web-reconciliation` ở erp-web.

## Nền đối soát bằng Excel (KINDU-6942; giao diện đã gỡ ở KINDU-7104)

Quy tắc hạng mục, kết luận và áp dụng ở mục này vẫn đúng cho trang web. Script đối soát tháng (`scripts/garage-debt-reconciliation`) còn dùng phần dựng sheet. Các gạch đầu dòng từ "Thư mục" trở xuống mô tả nền có từ KINDU-4995; chỗ nói về việc điền sheet `Đối chiếu`, `Hóa đơn` chỉ còn đúng với file tải từ bản cũ.

- **Sheet**: `Đối soát`, `Thông tin phiếu`, `Thu chi`, `HĐ đầu ra`, `HĐ đầu vào`, `Sao kê`, rồi `Đối chiếu`, `Hóa đơn` (khóa, chỉ tham khảo). Tên file `doi-soat-pdv-<kỳ hoặc mã phiếu>.xlsx`. Cột khai báo một chỗ ở `helpers/reconciliation-garage-work-columns.ts`.
- **Đối soát**: mỗi hàng là một hạng mục (khoản của `debts_garage`: Thu khách hàng, Thu bảo hiểm, Chi nhà cung cấp, Chi hoa hồng) với tối đa một mã thu chi, một mã sao kê, một mã hóa đơn. Số phải thu/trả và Kết luận chỉ ở hàng đầu của hạng mục. 200 hàng trống cuối có sẵn công thức.
- **Sheet nguồn**: toàn bộ chứng từ trong kỳ kể cả chưa gắn, cộng chứng từ ngoài kỳ đã gắn với phiếu trong file. Hóa đơn chỉ đọc `finance_invoices`. File một phiếu lấy từ đầu tháng của phiếu tới ngày tải.
- **Công thức** (`-work-formulas`, `-work-calc`): chỉ quét vùng có dữ liệu, không XLOOKUP/TEXTJOIN, không lấy số từ hai sheet cũ. Mọi ô ghi kèm `result`; sửa công thức thì sửa cả hai file và so lại bằng LibreOffice.
- **Quy tắc**: chỉ phiếu thu chi "Chuyển khoản" của phiếu có xuất hóa đơn mới báo thiếu sao kê; hoa hồng, vật tư kho không đòi hóa đơn; lệch tới 1 đồng là khớp. Lợi nhuận chỉ tính phiếu Hoàn thành, dòng tổng loại phiếu hủy.
- **Tải lên**: đọc sheet `Đối soát` (`-work-parse`, `-work-changes`, `-work-checks`, `ReconciliationGarageWorkPreviewService`). File chỉ THÊM: phiếu mới (Mã thu chi trống, điền Ngày, Số tiền, Phương thức), sao kê cho phiếu chưa gắn, hóa đơn cho hạng mục. Sửa Mã PDV, Hạng mục, Đối tượng của hàng có sẵn là lỗi; ô có sẵn khác bị sửa thì chỉ hiện để xem. Vượt số còn nợ là cảnh báo phải tự chọn, riêng hoa hồng là lỗi.
- **Áp dụng**: phiếu mới trừ đúng khoản của hàng (`caseSplits.debtLines`). Hóa đơn cấn vào khoản qua `DebtInvoicesCommandService.allocateWithin`; sổ cấn bắt buộc có khóa, dùng `recon:<batchId>:<changeId>`. Hoàn tác gỡ theo thứ tự ngược.
- **File bản cũ**: ảnh chụp không có `snapshot.work` thì đọc hai sheet cũ như trước. File mới bị xóa sheet `Đối soát` thì 400.
- **Quyền** (`ReconciliationGarageAccessService`): hóa đơn cần `INVOICES:READ`, ngân hàng `BANK_STATEMENTS:READ`, sổ quỹ `CASH_STATEMENTS:READ`; thiếu thì sheet ghi "Không có quyền xem" và không báo thiếu. Tải lại file từ lịch sử kiểm đủ quyền có lúc xuất. Áp hóa đơn cần thêm `GARAGE_DEBTS:UPDATE`. Người có `ErpResource.ATTACHMENTS` READ vẫn mở được file ở trang Tệp đính kèm, không qua kiểm tra này.
- **Giới hạn**: 10.000 dòng mỗi sheet nguồn, 10 MB. Đo trên `erp_demo`: 802 phiếu, 2,1 MB, 4,3 giây.
- **Đã biết**: sheet cũ `Đối chiếu` ghi số còn nợ chặn ở 0 nhưng công thức ra số âm khi thu dư, nên Excel tính lại sẽ khác vài ô.
- **Kiểm tra**: jest như cuối mục; smoke tự nhập một dòng sổ quỹ, một hóa đơn rồi dọn; E2E `garage-web-reconciliation` ở erp-web.


- **Thư mục**: `src/v2/modules/cashflow-garage/reconciliation/` (module `ReconciliationGarageModule`, đăng ký trong `app.module.ts`), route `api/v2/cashflow-garage/reconciliation`: `POST export` (`{dateFrom,dateTo}` hoặc `{caseIds}`), `POST preview` (multipart), `GET history?caseId=`, `GET :id`, `GET :id/file`, `POST :id/apply`, `POST :id/revert` (`dryRun`). Quyền: READ cho export/history/file, CREATE cho preview/apply, CREATE + DELETE cho revert. Audit `RECONCILIATION_EXPORT/APPLY/REVERT`.
- **Không theo chi nhánh** (anh chốt 2026-12-17, KINDU-5018): garage coi chi nhánh là field tùy chọn. Controller không đọc `x-erp-branch-id`; export lấy mọi PDV trong kỳ, preview không chặn PDV khác chi nhánh, lịch sử và lô không lọc theo chi nhánh. Phiếu tạo ra lấy chi nhánh của PDV (`recordVoucherWithin` với `branchId` undefined). Cột `branch_id` của lô giữ nhưng luôn null. Chỉ còn kiểm mã dòng tiền phải dùng được cho chi nhánh của PDV.
- **Bảng** `reconciliation_batches_garage` (migration `20261217100000`): lô EXPORT/UPLOAD/REVERT, ảnh chụp lúc tải, thay đổi, file (`FileOwnerType.GARAGE_CASE_RECONCILIATION`, tối đa 2 file: gốc và kết quả). Migration `20261221120000` thêm `change_count`, `applied_count` (backfill) và GIN `case_ids`.
- **File**: sheet `Đối chiếu`, mỗi PDV gồm các phiếu đang có (khóa thực thể `caseId:voucherId`, phiếu chia nhiều PDV hiện ở từng PDV) và 2 dòng trống, thêm 300 dòng trống cuối. Ô khóa màu xám; dropdown Loại, Bên trả, Phương thức, Nội dung (theo Thu/Chi), Trạng thái. Trần 2.000 PDV, 5.000 dòng, 10 MB.
- **Bố cục theo "Chi tiết trong kỳ"** (2026-12-17, KINDU-5060, `helpers/reconciliation-garage-columns.ts` `RECONCILIATION_GARAGE_SHEET_COLUMNS`, `reconciliation-garage-case-row.helper.ts`): cột dùng lại `CASE_PNL_COLUMNS` của báo cáo kỳ garage (cột Số phiếu đổi tên Mã PDV), thêm cột Hóa đơn đã gắn (ký hiệu-số), rồi các cột điền (Loại…Ghi chú), Mã phiếu, Khóa dòng. Mỗi PDV có một dòng PDV (Khóa dòng `CASE:<caseId>`, nền xám, in đậm, không dropdown, không vào ảnh chụp), ngay dưới là dòng phiếu (chỉ Mã PDV + ô điền) và 2 dòng trống. Dữ liệu PnL lấy qua `CasePnlDetailService.loadForCases` (cases-garage, export từ `CasesGarageModule`: `PeriodPnlQueryService.loadCasePnlRowsByIds` không lọc ngày hoàn thành/`BASE_FILTER` + công nợ `mergeCaseDebts`, cùng nguồn với sheet báo cáo kỳ). Freeze `xSplit` tới cột Mã PDV. Parser chỉ đọc cột nhập theo tiêu đề nên file bố cục cũ (cột PDV lặp trên từng dòng) vẫn đọc được; dòng PDV không có ô điền thì tự bỏ, có điền thì lỗi "Dòng PDV chỉ để xem". Ô khóa của dòng phiếu chỉ còn Mã PDV và Mã phiếu.
- **Bố cục theo style "Chi tiết trong kỳ", tách vùng điền / vùng xem** (2026-12-18, KINDU-5104): sheet dựng bằng ExcelJS với lớp chung `cases-garage/export/case-pnl-sheet.helper.ts` (`casePnlCellValues`, `addCasePnlSums`, `styleCasePnlCells`, `applyCasePnlSheetLayout`; `buildCasePnlSheet` của báo cáo kỳ cũng gọi lớp này, file ra không đổi). Dòng 1 SUM, dòng 2 SUBTOTAL, dòng 3 dải nhãn vùng (`VÙNG ĐIỀN: kế toán nhập phiếu thu chi` nền hổ phách trên cột điền, `CHỈ XEM: thông tin PDV, hệ thống không đọc` nền xám), dòng 4 tiêu đề, dòng 5 ví dụ `VD`, dữ liệu từ dòng 6 (`RECONCILIATION_GARAGE_HEADER_ROW`, `RECONCILIATION_GARAGE_FIRST_DATA_ROW`). Thứ tự cột (`RECONCILIATION_GARAGE_SHEET_COLUMNS`, `zone: fill|view`): STT, Mã PDV, Loại…Ghi chú, Mã phiếu, Khóa dòng (ẩn) | Hóa đơn đã gắn, các cột `CASE_PNL_COLUMNS` từ Biển số. Màu vùng `RECONCILIATION_GARAGE_ZONE_COLORS`; viền dày trước cột xem đầu tiên; ghi chú "Chỉ xem…" ở tiêu đề cột xem; không protect sheet (để bấm được +/-). Dòng PDV ghi công thức PnL và cộng vào SUM; dòng phiếu và 1 dòng trống (`RECONCILIATION_GARAGE_BLANK_PER_CASE = 1`) có `outlineLevel = 1`, `summaryBelow = false`. Nhóm cột PnL thu gọn được như báo cáo kỳ. Freeze `xSplit: 2`, `ySplit: 4`. Snapshot giữ PnL thô (ngày ISO), workbook tự format. Parser `findHeader` tìm dòng tiêu đề trong 6 dòng đầu (file mới dòng 4, file cũ dòng 1), chỉ đọc dòng sau tiêu đề. Các mục "hàng 2 ví dụ / hàng 3 PDV / 2 dòng trống" bên dưới là bố cục cũ.
- **Hướng dẫn trong file** (2026-12-17, KINDU-5023, `helpers/reconciliation-garage-guide.ts`): cột bắt buộc (Mã PDV, Loại, Ngày, Số tiền, Phương thức, Nội dung) có hậu tố ` (*)`, mọi ô tiêu đề có ghi chú; hàng 2 là dòng ví dụ (Khóa dòng `VD`, nền vàng, chữ nghiêng), cố định 2 hàng đầu (`ySplit: 2`), dữ liệu từ hàng 3 (hàng 3 là dòng PDV đầu tiên). Đọc file bỏ hậu tố `(*)` và bỏ dòng `VD` kể cả khi bị sửa; file cũ (không `(*)`, không dòng ví dụ) vẫn đọc được.
- **Sheet `Hóa đơn`** (KINDU-5023, `helpers/reconciliation-garage-invoice-sheet.helper.ts`, `reconciliation-garage-invoice-changes.helper.ts`): cột Mã PDV (*), Chiều (Ra/Vào, trống = Ra), Ký hiệu (*), Số HĐ (*), MST người bán (bắt buộc với hóa đơn Vào), Ghi chú, Khóa dòng (ẩn). Hóa đơn đã gắn tải sẵn (xám), cột số HĐ/MST định dạng chữ. Tra `finance_invoices` chưa xóa theo `upper(serial_no)` + `invoice_no_normalized` + chiều (+ MST nếu điền); không thấy hoặc nhiều hơn một = lỗi dòng; đã gắn hoặc lặp trong file = bỏ qua. Dòng mới → `LINK_ADD` `target=INVOICE`; dòng đã gắn bị xóa → `MISSING`, bị sửa → `MISMATCH` (chỉ xem, file chỉ THÊM liên kết). Lô EXPORT cũ không có `snapshot.invoices` hoặc file không có sheet thì bỏ qua phần hóa đơn.
- **Gắn sao kê cho phiếu có sẵn** (KINDU-5023, `helpers/reconciliation-garage-links.helper.ts`): phiếu chưa có mã dòng tiền mà file điền Mã dòng tiền → `LINK_ADD` `target=MANAGEMENT` (thay vì `MISMATCH`); kiểm phiếu chưa hủy, chưa gắn dòng khác, đúng chiều, chi nhánh, không vượt tiền. Phiếu đã có mã mà file đổi hoặc xóa vẫn là `MISMATCH`.
- **Xem trước toàn bộ file, cảnh báo và gợi ý** (2026-12-18, KINDU-5149):
  - Phiếu mới có Mã dòng tiền không dùng được (không tồn tại, sai chiều, chi nhánh khác, vượt tiền) không còn là lỗi: change `CREATE` giữ lại, `managementId = null`, `conflict = true`, `warning {message, hint}`; không cộng vào `usedByCode`. Kế toán chọn thì phiếu được tạo, trừ nợ, không gắn dòng tiền. Phiếu mới của PDV đổi thu chi sau khi tải file (`conflict` từ diff) cũng có `warning` ("PDV đã có thay đổi thu chi sau khi tải file"); hai cảnh báo thì gộp.
  - `ReconciliationGarageRowError` có `hint` và `sheet` (`RECON`/`INVOICE`); câu gợi ý gom ở `helpers/reconciliation-garage-hints.ts` (`RECONCILIATION_GARAGE_HINTS`).
  - `helpers/reconciliation-garage-review.helper.ts` `buildReconciliationGarageReview` (kiểu ở `reconciliation-garage-review.types.ts`): mọi dòng của hai sheet và dòng bị xóa khỏi file (`missing:<id>`, `rowNumber` null), nhóm theo PDV theo thứ tự file, nhóm `caseId = null` cuối; mỗi dòng có `status` (ERROR > WARNING > CREATE > LINK > MISMATCH > MISSING > UNCHANGED), `changeIds`, `cells`, `current` (phiếu có sẵn), `messages {level, text, hint}`. Lỗi không khớp dòng nào vào nhóm chưa xác định. Preview trả `review`, không lưu vào lô.
- **Lịch sử đối chiếu: Đã bỏ, file kết quả** (2026-12-18, KINDU-5162): trạng thái lô `DISCARDED` (varchar, không migration). Upload mới hoặc áp một lô thì các lô `UPLOAD`/`PREVIEWED` khác cùng `parentId` (file xuất) thành `DISCARDED`; `POST :batchId/discard` (CREATE, audit `RECONCILIATION_DISCARD`) bỏ tay lô chờ; lô đã bỏ áp hay bỏ lại đều 409 "Lô này đã được áp dụng, hoàn tác hoặc bỏ". Lịch sử trả thêm `appliedCount` (số thay đổi `applied`) và `hasResultFile` (lô upload APPLIED/REVERTED). Áp xong facade gọi `ReconciliationGarageFileService.storeResult` (sau commit, lỗi chỉ log): parse lại file gốc, dựng `buildReconciliationGarageReview` từ snapshot lô xuất + `snapshot.rows/errors` + `changes`, `buildReconciliationGarageResultWorkbook` (`helpers/reconciliation-garage-result.helper.ts`) thêm cột "Kết quả" cuối sheet Đối chiếu (dòng tiêu đề theo `findReconciliationGarageHeader`) và sheet Hóa đơn (dòng 1): Đã áp dụng / Đã áp dụng, không gắn sao kê / Bỏ qua / Lỗi: … / Chỉ xem / Không đổi; lưu attachment `<tên>-ket-qua.xlsx`, ghi `snapshot.resultFile`. `GET :batchId/file?variant=result` đọc file đó, chưa có thì dựng lại; lô chưa áp 400. Owner policy cho 2 tệp mỗi lô (gốc + kết quả).
- **So ba chiều** (`diffEntityRows` của `core/engines/reconciliation`): dòng mới → `CREATE` (chọn được); phiếu có sẵn bị sửa → `MISMATCH`, bị xóa khỏi file → `MISSING`, cả hai chỉ để xem, không sửa hay hủy phiếu từ file. Kiểm quy tắc phiếu (`assertGarageVoucherRules`, hoa hồng), PDV hủy/xóa, mã dòng tiền đúng chiều, chi nhánh và đủ số tiền.
- **Áp dụng**: `ReconciliationGarageApplyService` kế thừa `AbstractFlow<DebtFlowEvent>` (operation `reconciliation-garage.apply|discard|revert`), trả `FlowResult`. Một transaction, khóa lô qua `ReconciliationGarageBatchService.lock` (`pessimistic_write`). PDV hủy/xóa hoặc đổi dấu nhóm phiếu so với lúc xem trước thì issue `RECONCILIATION_STALE` (`ref {type: CASE_GARAGE, id, code}`), 400 `{message, issues}`, không ghi gì (upload lại). Chọn được `CREATE` và `LINK_ADD`. Tạo phiếu qua `GarageDebtsFlowService.recordVoucherWithin` (`source = RECONCILIATION`, `extra_data {reconBatchId, reconRow}` làm khóa idempotency) rồi `GarageVoucherManagementLinkService.linkWithin` nếu có mã dòng tiền. `LINK_ADD` đi qua `ReconciliationGarageLinkApplyService`: MANAGEMENT gọi `linkWithin`; INVOICE gọi `CaseLinkedInvoiceCommandService.linkInTransaction` (module import `CasesGarageModule`), lưu `linkId`, sau commit `afterCommit` dựng lại sổ nợ khi cờ OJ đổi. Hoàn tác: gỡ liên kết trước (`unlinkWithin` / `unlinkInTransaction`, bỏ qua liên kết đã bị gỡ hoặc đổi), rồi hủy phiếu qua `changeVoucherStatusWithin`, bỏ qua phiếu đã bị sửa sau khi áp.
- **Upload lỗi**: `ReconciliationGarageFileService.storeOrDiscard` xóa lô vừa tạo nếu lưu file lên S3/R2 lỗi rồi ném lại lỗi gốc (không để lô EXPORT/UPLOAD không có file).
- **Dùng core `engines/reconciliation`** (2026-12-21, KINDU-5193): entity `ReconciliationBatchGarage` kế thừa `BaseReconciliationBatchEntity`; `ReconciliationGarageBatchService` (lock, discard, discardSiblings, markApplied, markReverted, createRevert), `ReconciliationGarageFileService` (file qua `RECONCILIATION_ATTACHMENT_PORT`, chỉ cài `buildResult`), `ReconciliationGarageQueryService` (lịch sử chỉ đọc cột nền, không đọc `changes`) và owner policy đều kế thừa lớp `Abstract*`/`Base*` của core. Đổi tên 2026-12-21: file `reconciliation-garage-*`, class `ReconciliationGarage*`, hằng `RECONCILIATION_GARAGE_*`; route, quyền, `FileOwnerType`, `actionType` audit giữ nguyên.
- **Kiểm tra**: `bunx jest src/v2/modules/cashflow-garage/reconciliation src/v2/core/engines/reconciliation`; smoke `GARAGE_RECON_SMOKE_WRITE=1 bun test/smoke/garage-case-reconciliation.smoke.mjs`.
