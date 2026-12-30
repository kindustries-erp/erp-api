---
name: company-profile-management
description: Hồ sơ công ty V2 (API): singleton `company_profile_management`, core `company-profile-core`, route `/api/v2/company-profile-management`, mirror 1 chiều sang `company_profile` cũ, RBAC `company_profile:update`.
---

# `company-profile-management` (API V2)

## Kiến trúc
- **Core (`src/v2/core/data/company-profile/`)**: `BaseCompanyProfileEntity` (`CoreSoftDeletableEntity`), `CompanyProfileContract`, `BaseUpdateCompanyProfileDto`, `BaseCompanyProfileResponseDto`, `company-profile-mapper.helper.ts`, `AbstractCompanyProfileQueryService`, `AbstractCompanyProfileCommandService`.
- **Module (`src/v2/modules/company-profile-management/`)**: `CompanyProfileManagement` (`@Entity('company_profile_management')`), `CompanyProfileQueryService`, `CompanyProfileCommandService` (mirror 1 chiều sang bảng `company_profile` cũ trong cùng transaction, không chạm `gdt_portal_*`), `CompanyProfileManagementService` (Facade), `CompanyProfileController`.

## Endpoints (`/api/v2/company-profile-management`)
- `GET /`: `JwtAuthGuard` — trả `{ message, data: CompanyProfileResponseDto }` (đã loại bỏ `gdt_portal_*`).
- `PATCH /`: `JwtAuthGuard` + `CoreRbacGuard` (`ErpResource.COMPANY_PROFILE`, `ErpAction.UPDATE`) — cập nhật hồ sơ + `extraData`.
- `POST /logo`: `JwtAuthGuard` + `CoreRbacGuard` (`ErpResource.COMPANY_PROFILE`, `ErpAction.UPDATE`) — upload ảnh (`PNG`/`JPG`/`WEBP`/`SVG`, tối đa 5MB).
- `POST /document-logo`: cùng guard, quyền và response với `POST /logo`, chỉ nhận `PNG`/`JPG` tối đa 5MB và kiểm byte đầu của file (`helpers/company-logo-upload.helper.ts`). Hai route chỉ lưu file và trả URL; hồ sơ đổi logo khi gọi `PATCH`.

## Callers nội bộ
- `sales-orders-core`, `goods-receipts-core`, `purchase-orders-core`, `goods-issues-core`, `production-core` inject `CompanyProfileManagementService`.
- `src/company-profile/` (V1 `/api/v1/company-profile`) ủy quyền sang `CompanyProfileManagementService`.
- `erp-invoices-core/services/invoice-portal.service.ts` giữ nguyên truy vấn bảng `company_profile` cho `gdt_portal_*`.
- `accounting_regime` varchar(10) NOT NULL DEFAULT `TT133`, CHECK `TT200|TT133` (migration `20261222230000`; mặc định đổi sang TT133 và chuyển hồ sơ đang TT200 ở `20261223000000`, KINDU-5987). `DEFAULT_ACCOUNTING_REGIME = TT133`. DTO `accountingRegime`, `getAccountingRegime()` cho báo cáo B01/B02/B03. Không mirror sang bảng legacy. Hook `applyUpdates` ở `AbstractCompanyProfileCommandService`.

- `document_logo` text null (migration `20261229100000`, KINDU-6710), DTO `documentLogo`: logo cho bản in, PDF, Excel; null là dùng `logo`. Không mirror sang bảng legacy. `CaseRepairQuoteExportService` chọn logo chứng từ, rồi logo web, rồi logo dự phòng đóng gói.

- `purchase_accrual_account_id`, `sale_accrual_account_id` (uuid null, FK `chart_of_accounts_management`, migration `20261225140000`, KINDU-6234): TK treo hàng mua và doanh thu chờ hóa đơn; null là dùng 335 và 3387. DTO `purchaseAccrualAccountId`, `saleAccrualAccountId`; `assertAccrualAccounts` chỉ nhận TK gốc đang dùng, hai TK phải khác nhau. Chỉ kiểm khi đổi lựa chọn, nên TK đã chọn mà bị ngừng dùng không chặn việc lưu thông tin khác.
