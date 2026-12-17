---
name: company-profile-management
description: Hồ sơ công ty V2 (API): singleton `company_profile_management`, core `company-profile-core`, route `/api/v2/company-profile-management`, mirror 1 chiều sang `company_profile` cũ, RBAC `company_profile:update`.
---

# `company-profile-management` (API V2)

## Kiến trúc
- **Core (`src/v2/core/company-profile-core/`)**: `BaseCompanyProfileEntity` (`CoreSoftDeletableEntity`), `CompanyProfileContract`, `BaseUpdateCompanyProfileDto`, `BaseCompanyProfileResponseDto`, `company-profile-mapper.helper.ts`, `AbstractCompanyProfileQueryService`, `AbstractCompanyProfileCommandService`.
- **Module (`src/v2/modules/company-profile-management/`)**: `CompanyProfileManagement` (`@Entity('company_profile_management')`), `CompanyProfileQueryService`, `CompanyProfileCommandService` (mirror 1 chiều sang bảng `company_profile` cũ trong cùng transaction, không chạm `gdt_portal_*`), `CompanyProfileManagementService` (Facade), `CompanyProfileController`.

## Endpoints (`/api/v2/company-profile-management`)
- `GET /`: `JwtAuthGuard` — trả `{ message, data: CompanyProfileResponseDto }` (đã loại bỏ `gdt_portal_*`).
- `PATCH /`: `JwtAuthGuard` + `CoreRbacGuard` (`ErpResource.COMPANY_PROFILE`, `ErpAction.UPDATE`) — cập nhật hồ sơ + `extraData`.
- `POST /logo`: `JwtAuthGuard` + `CoreRbacGuard` (`ErpResource.COMPANY_PROFILE`, `ErpAction.UPDATE`) — upload ảnh (`PNG`/`JPG`/`WEBP`/`SVG`, tối đa 5MB).

## Callers nội bộ
- `sales-orders-core`, `goods-receipts-core`, `purchase-orders-core`, `goods-issues-core`, `production-core` inject `CompanyProfileManagementService`.
- `src/company-profile/` (V1 `/api/v1/company-profile`) ủy quyền sang `CompanyProfileManagementService`.
- `erp-invoices-core/services/invoice-portal.service.ts` giữ nguyên truy vấn bảng `company_profile` cho `gdt_portal_*`.
