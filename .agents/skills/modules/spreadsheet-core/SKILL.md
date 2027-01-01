---
name: spreadsheet-core
description: Lõi base-only của họ bảng tính (erp-api) tại src/v2/core/engines/spreadsheet - enum style ô (định dạng, căn lề, viền), type sheet/cell, BaseSpreadsheetEntity (abstract, không @Entity), DTO sheet dùng chung (@IsEnum, strike, freezeCol), validator MaxJsonPayloadBytes và engine xuất .xlsx thuần (ExcelJS). Module cụ thể: spreadsheet-personal.
---

# Spreadsheet Core (`erp-api`)

Lõi base để kế thừa, theo `erp-api-structure` (`references/v2-module.md` mục 0, 0a, 0b). Không có `@Entity`, `@Controller`, job hay bảng DB.

## 1. Nội dung

| Thư mục | Nội dung |
|---|---|
| `enums/spreadsheet-style.enum.ts` | `SpreadsheetCellFormat`, `SpreadsheetCellAlign`, `SpreadsheetCellVerticalAlign`, `SpreadsheetBorderLineStyle`. Giá trị chuỗi trùng JSON đã lưu, không cần migrate dữ liệu. |
| `types/spreadsheet-sheet.types.ts` | `SpreadsheetSheetData`, `SpreadsheetCellData`, `SpreadsheetCellStyle` (có `strike`), `freezeCol`, `hiddenRows`/`hiddenCols`, `merges` (`SpreadsheetMerge`), `cell.note`, vùng lọc `filterRow`/`filterRowEnd`/`filterColRange`. Web thêm trường mới vào sheet thì DTO phải nhận trước, nếu không lưu báo 400 (`forbidNonWhitelisted`). |
| `entities/base-spreadsheet.entity.ts` | `BaseSpreadsheetEntity` (abstract): `title`, `description`, `active_sheet_id`, `sheets` (jsonb); extends `CoreSoftDeletableEntity`. |
| `dto/spreadsheet-sheet.dto.ts` | `SpreadsheetSheetDto`, `SpreadsheetCellStyleDto`, `SpreadsheetCellBorderDto`, `SpreadsheetBorderEdgeDto`, `SpreadsheetMergeDto`, `SpreadsheetPivotDto` (`dto/spreadsheet-pivot.dto.ts`), hằng giới hạn ở `dto/spreadsheet-limits.constants.ts` (`SPREADSHEET_MAX_*`, `SPREADSHEET_MAX_NOTE_LENGTH` = 1000; 10.000 dòng, 52 cột, 10 sheet, payload 16 MB; `main.ts` nhận body 20 MB riêng cho `/api/v2/spreadsheet-personal`, đường khác vẫn 10 MB; `SPREADSHEET_PIVOT_MAX_*`). |
| `dto/spreadsheet-sheets.field.ts` | `SpreadsheetSheetsField()`: trường `sheets` của mọi DTO bảng tính. `class-transformer` chậm theo bình phương số ô nên `cells` được gắn lại nguyên bản; bước kiểm tra `cells` vẫn chạy. DTO mới dùng decorator này, không tự khai `@Type`. |
| `enums/spreadsheet-pivot.enum.ts`, `types/spreadsheet-pivot.types.ts` | Cấu hình pivot `sheet.pivot` (KINDU-7035). API chỉ kiểm và lưu; web tính kết quả và gửi sẵn trong `cells`, nên xuất Excel không tính lại pivot. Trường trình bày (`layout`, `subtotalPosition`, `grandTotalScope`, `repeatLabels`, `blankRows`), `range.exact` và `style.indent` (0–15) đều không bắt buộc (KINDU-7055): đẩy API trước web, nếu không lưu sẽ lỗi 400. |
| `validators/` | `MaxJsonPayloadBytes(maxBytes)`, `MaxCellNoteLength`. |
| `engines/` | `buildSpreadsheetWorkbookBuffer`, `sanitizeSpreadsheetSheetName`, `resolveSpreadsheetCellValue`, `applySpreadsheetCellStyle` (hàm thuần, không DI). Xuất giữ dòng/cột ẩn, `mergeCells`, `cell.note`. |

Import qua barrel `@/v2/core/engines/spreadsheet`.

## 2. Đánh giá use case (field → lõi hay module)

| Field | Cá nhân (`spreadsheet-personal`) | Nhóm dùng chung | Mẫu báo cáo phòng ban | Kết luận |
|---|---|---|---|---|
| `title`, `description` | Cần | Cần | Cần | Lõi |
| `active_sheet_id`, `sheets` | Cần | Cần | Cần | Lõi |
| `created_by` (chủ sở hữu) | Chủ duy nhất | Người tạo, nhưng quyền theo nhóm | Phòng ban sở hữu | Module |
| Quyền truy cập | `PersonalScopeGuard` | ACL nhóm | RBAC theo phòng ban | Module |

## 3. Module kế thừa

- `src/v2/modules/spreadsheet-personal/`: bảng `spreadsheet_personal`, route `api/v2/spreadsheet-personal`. Xem skill `spreadsheet-personal`.

## 4. Kiểm tra

```bash
bunx jest src/v2/core/engines/spreadsheet --forceExit
bun test plop-helpers/apiCoreLayout.test.mjs
```
