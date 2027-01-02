---
name: spreadsheet-personal
description: Module backend V2 Bảng tính cá nhân (bảng spreadsheet_personal, /api/v2/spreadsheet-personal) kế thừa lõi spreadsheet-core; cách ly tuyệt đối theo user qua PersonalScopeGuard, lưu nhiều sheet/style/border/filter/freeze dạng JSONB và xuất Excel (.xlsx) giữ công thức qua engine của core.
---

# Spreadsheet Personal (`erp-api`)

Lõi dùng chung: `src/v2/core/engines/spreadsheet` (skill `../spreadsheet-core/SKILL.md`). Module chỉ giữ entity cụ thể, route, Facade, sub-service, mapper, ownership và DTO riêng.

## 1. Phạm vi & Cách ly dữ liệu
- Nhóm **CÁ NHÂN** (`PersonalScopeGuard` + `JwtAuthGuard`, không qua `CoreRbacGuard`, `@AuditLog({ skip: true })`).
- Mọi truy vấn và thao tác đều lọc `createdBy = :userId` (`assertSpreadsheetOwnership`); không có Admin bypass, chặn phiên `impersonatorId`.

## 2. Database (`spreadsheet_personal`)
- Entity: `src/v2/modules/spreadsheet-personal/entities/spreadsheet-personal.entity.ts` (`SpreadsheetPersonalEntity extends BaseSpreadsheetEntity`, thêm `created_by` có index `IDX_spreadsheet_personal_created_by`).
- Migration:
  - `1795000000000-CreatePersonalSpreadsheetsTable.ts` (tạo bảng tên cũ `personal_spreadsheets`).
  - `1795100000000-RenamePersonalSpreadsheetsToSpreadsheetPersonal.ts` (đổi bảng, PK, 2 CHECK, 2 index; có `down`).
- Cột: `id`, `title`, `description`, `active_sheet_id`, `sheets` (jsonb, CHECK array), `created_by`, `extra_data` (jsonb, CHECK object), `is_deleted`, `created_at`, `updated_at`.

## 3. Cấu trúc
- Facade `spreadsheet-personal.service.ts` → `services/spreadsheet-personal-{query,command,export}.service.ts`.
- `services/spreadsheet-personal-export.service.ts` mỏng, delegate `buildSpreadsheetWorkbookBuffer` / `sanitizeSpreadsheetSheetName` của core.
- `helpers/spreadsheet-personal.mapper.ts`, `helpers/spreadsheet-personal-ownership.helper.ts`.
- DTO: `CreateSpreadsheetPersonalDto` (sheets validate bằng `SpreadsheetSheetDto` của core, `@MaxJsonPayloadBytes`), `UpdateSpreadsheetPersonalDto`, `QuerySpreadsheetPersonalDto` (`deleted?: SpreadsheetPersonalDeletedFilter`), `ExportSpreadsheetPayloadDto`, response DTO.
- Giới hạn 10.000 dòng mỗi sheet, 16 MB mỗi lần lưu; sheet có `pivot` lưu cả cấu hình và ô đã dựng. API phải lên trước web: web gửi trường DTO chưa có thì lưu báo 400.
- Enum: `enums/spreadsheet-personal-deleted-filter.enum.ts`; enum style ô (`SpreadsheetCellFormat`, `SpreadsheetCellAlign`, `SpreadsheetCellVerticalAlign`, `SpreadsheetBorderLineStyle`) ở core.

## 4. API Endpoints (`/api/v2/spreadsheet-personal`)
- `GET /` — Danh sách phân trang `{ items, pagination }`; `?deleted=only` xem thùng rác (giá trị khác → 400).
- `POST /export` — Xuất `.xlsx` từ payload workbook hiện tại (công thức `{ formula }`, `numFmt`, font kể cả `strike`, fill, alignment, border, freeze dòng + cột, `autoFilter`).
  - `format`: `xlsx` (mặc định) hoặc `xlsm` có macro tô sáng hàng, cột (KINDU-7267). Macro là khối cố định dựng bằng `bun scripts/spreadsheet-vba/build.ts`, mã nguồn `ThisWorkbook.cls`.
  - Điều kiện lọc (`columnFilters`) ghi vào `filterColumn` bằng `spreadsheet-xlsx-filter.helper.ts`; hàng ẩn lấy theo `hiddenRows` client gửi.
- `GET /:id`, `GET /:id/export`.
- `PATCH /:id` nhận `expectedUpdatedAt?` (ISO 8601): khác `updatedAt` hiện tại thì 409 `{ code: "SPREADSHEET_STALE", updatedAt }` (`assertNotStale` trong command service). Không gửi thì ghi đè như cũ.
- `POST /`, `PATCH /:id`, `POST /:id/duplicate`, `PATCH /:id/restore`, `DELETE /:id`, `DELETE /:id/permanent`.
- Route cũ `/api/v2/personal-spreadsheets` đã bỏ (404). Web phải deploy cùng đợt.

## 5. Kiểm tra
```bash
cd erp/erp-api
bunx jest src/v2/modules/spreadsheet-personal src/v2/core/engines/spreadsheet --forceExit
bun run type:check
bun .agents/skills/erp-api-structure/scripts/scan-oversized-files.ts --strict
bun run test:smoke:spreadsheet-personal   # cần E2E_PASSWORD, E2E_API_URL
```
