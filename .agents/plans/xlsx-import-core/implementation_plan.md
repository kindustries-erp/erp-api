# Import Excel Core (xlsx-core): Kế Hoạch Triển Khai (erp-api)

## Context
Mỗi module đang tự viết phần import Excel: BOM (`bom-core.service.ts` `parseBomLines`, `generateImportTemplate`) và sao kê ngân hàng (`bank-transactions-core/parsers/*`). Mỗi nơi có cách tìm header, ép kiểu ô (richText, số có dấu phẩy, ngày VN) và báo lỗi riêng. Các lỗi chỉ báo dòng sai đầu tiên, upload không có giới hạn dung lượng (security-baseline ghi nhận 2 vi phạm này). `src/v2/core/xlsx-core` hiện chỉ có helper chart cho export.

Mục tiêu: dựng **lõi import Excel dùng chung** trong `src/v2/core/xlsx-core/import/`. Theo chỉ đạo của anh, đợt này **chỉ làm lõi mới, không sửa BOM, bank hay module cũ nào**. Các module cũ chuyển sang lõi ở đợt sau, khi anh ra lệnh riêng.

Track: N/A (không chạm module v1/v2 cụ thể)
Structure: /erp-api-structure. Lõi chỉ gồm type, helper thuần, service trừu tượng và barrel; không `@Entity`, `@Controller`, service cụ thể hay bảng DB, theo quy tắc lõi v2 và test `plop-helpers/apiCoreLayout.test.mjs`.
Consistency Check: đạt (AC ↔ task bên dưới; không có DB/endpoint nên không cần smoke)
Plane: không theo dõi (user chọn 2026-12-01)

## 🔎 Tiền lệ trên Plane
- Không quét: user chọn không dùng Plane.

## 📝 Spec
- **Phạm vi**: thêm thư mục `import/` vào xlsx-core, gồm đọc file xlsx/csv, dò header theo tên hoặc alias, ép kiểu ô, validate từng dòng và gom lỗi, kết quả chạy thử (dry-run), sinh template, cấu hình upload an toàn, service trừu tượng điều phối, spec và Module Skill.
- **Ngoài phạm vi**: sửa BOM, bank-transactions hoặc parser cũ; endpoint mới; thay đổi DB; Web; chạy import nền (job).
- **Use case đa ngành** (theo quy tắc lõi, ghi vào SKILL): dòng BOM (cột cố định, tra SKU), sao kê ngân hàng (header nằm ở dòng bất kỳ, alias tiếng Việt), danh mục vật tư hoặc khách hàng (enum, trùng mã), số dư đầu kỳ hoặc công nợ (số, ngày), danh sách nhân sự hoặc bệnh nhân, thiết bị bảo hành (ngoài ERP).

Tiêu chí chấp nhận:
- `AC-1`: tìm được dòng header trong N dòng đầu theo tên hoặc alias (không phân biệt hoa thường, dấu, khoảng trắng); thiếu cột bắt buộc thì báo lỗi có tên cột.
- `AC-2`: ép kiểu ô `string | number | date | boolean | enum` đúng với richText, formula, hyperlink, số `1.234.567` hoặc `1,234,567`, ngày `dd/MM/yyyy` và Date của Excel.
- `AC-3`: parse trả về **mọi** lỗi `{ row, column, code, message }`, không dừng ở lỗi đầu; bỏ dòng trống; chặn khi vượt `maxRows`; báo trùng theo `uniqueBy`.
- `AC-4`: đọc được cả `.xlsx` và `.csv`; file sai định dạng hoặc hỏng trả lỗi có kiểm soát, không lộ stack.
- `AC-5`: sinh template từ schema: header in đậm, cột bắt buộc có `(*)`, cố định dòng đầu, dropdown cho enum, có dòng ví dụ và sheet tham chiếu tùy chọn.
- `AC-6`: `xlsxImportUploadOptions()` có `limits.fileSize` và `fileFilter` chỉ nhận `.xlsx/.csv`, đúng mục 4 của security-baseline.
- `AC-7`: `AbstractXlsxImportService.run(file, { dryRun })`. Dry-run trả bản xem trước và không gọi `commit`. Chạy thật chỉ commit khi không có lỗi, và lỗi nghiệp vụ từ hook `validateBusiness` được gộp chung vào danh sách lỗi.
- `AC-8`: barrel export đủ; `apiCoreLayout.test.mjs` vẫn PASS; Module Skill `xlsx-core` mô tả contract và có bảng use case.

| AC | Task | Verification |
| :--- | :--- | :--- |
| AC-1 | 2.2.2 | `bunx jest src/v2/core/xlsx-core/import/header-locator` |
| AC-2 | 2.2.1 | `bunx jest src/v2/core/xlsx-core/import/cell-value` |
| AC-3 | 2.2.3 | `bunx jest src/v2/core/xlsx-core/import/row-parser` |
| AC-4 | 2.2.4 | `bunx jest src/v2/core/xlsx-core/import/workbook-reader` |
| AC-5 | 2.2.5 | `bunx jest src/v2/core/xlsx-core/import/template-builder` |
| AC-6 | 2.2.6 | `bunx jest src/v2/core/xlsx-core/import/upload-options` |
| AC-7 | 2.2.7 | `bunx jest src/v2/core/xlsx-core/import/abstract-xlsx-import` |
| AC-8 | 2.3.1, 3.1.1, 3.2.1 | `bunx tsc --noEmit`, `node --test plop-helpers/apiCoreLayout.test.mjs` |

## ⚠️ User Review Required
- Lõi tự có bộ parse ngày và số kiểu VN, không import từ `bank-transactions-core/parsers/date-parser.ts`, vì lõi không được phụ thuộc vào module cũ. Hai bản sẽ trùng nhau cho tới khi bank chuyển sang lõi.
- Không có breaking change: không đổi endpoint, DTO hay DB.

## ❓ Open Questions
- [x] (giả định đã chọn) `maxRows` mặc định: em đề xuất **5.000 dòng**, dung lượng tối đa **10 MB**, module có thể ghi đè.

## 🏛️ Thiết kế kỹ thuật

```mermaid
graph LR
  C["Controller của module (đợt sau)<br/>FileInterceptor(xlsxImportUploadOptions())"] --> S["XxxImportService extends AbstractXlsxImportService"]
  S --> R["readImportWorkbook (xlsx/csv)"]
  R --> H["locateHeader (alias, bỏ dấu)"]
  H --> P["parseImportRows (ép kiểu + validate + uniqueBy)"]
  P --> B["validateBusiness() hook: tra DB theo lô"]
  B -->|dryRun hoặc có lỗi| V["ImportPreview { rows, errors }"]
  B -->|không lỗi| CM["commit() hook: QueryRunner transaction"]
```

Cấu trúc file (mỗi file dưới 200 dòng, kèm `.spec.ts`):
```
src/v2/core/xlsx-core/import/
  xlsx-import.types.ts          ImportColumnDef<T>, ImportSchema<T>, ImportRowError, ImportParseResult<T>, ImportPreview<T>, ImportRunOptions
  xlsx-import.constants.ts      XLSX_IMPORT_MAX_BYTES, XLSX_IMPORT_MAX_ROWS, ImportErrorCode
  cell-value.helper.ts          normalizeCellValue, coerceCell(def, raw) → { value } | { error }
  header-locator.helper.ts      normalizeHeaderText, locateHeader(sheet, columns, { scanRows })
  row-parser.helper.ts          parseImportRows(sheet, schema) → ImportParseResult
  workbook-reader.helper.ts     readImportWorkbook(buffer, filename) → Worksheet
  template-builder.helper.ts    buildImportTemplate(schema, { exampleRows, referenceSheets })
  upload-options.helper.ts      xlsxImportUploadOptions({ maxBytes })
  abstract-xlsx-import.service.ts
src/v2/core/xlsx-core/index.ts  [MODIFY] export thêm import/*
```

Contract chính:
```ts
interface ImportColumnDef<T> {
  key: keyof T & string; header: string; aliases?: string[];
  type: 'string' | 'number' | 'date' | 'boolean' | 'enum';
  required?: boolean; enumValues?: readonly string[];
  min?: number; max?: number; maxLength?: number;
  transform?: (v: unknown) => unknown;                    // chuẩn hóa thêm, ví dụ upper-case SKU
  validate?: (v: unknown, row: Partial<T>) => string | null;
  width?: number; example?: unknown; note?: string;       // dùng cho template
}
interface ImportSchema<T> {
  columns: ImportColumnDef<T>[]; sheetName?: string;
  headerScanRows?: number; maxRows?: number; uniqueBy?: (keyof T & string)[];
  stopWhen?: (raw: unknown[]) => boolean;                 // ví dụ dòng "TỔNG PHÁT SINH" của sao kê
}
interface ImportRowError { row: number; column?: string; code: ImportErrorCode; message: string }
interface ImportPreview<T> {
  dryRun: boolean; totalRows: number; validCount: number; errorCount: number;
  rows: { rowNumber: number; data: T }[]; errors: ImportRowError[];
}
abstract class AbstractXlsxImportService<T, TCommit = unknown> {
  protected abstract readonly schema: ImportSchema<T>;
  protected validateBusiness(rows): Promise<ImportRowError[]>   // mặc định []
  protected abstract commit(rows, ctx): Promise<TCommit>         // module tự mở QueryRunner/lock
  run(file, { dryRun, ctx }): Promise<ImportPreview<T> | { preview; result: TCommit }>
  buildTemplate(opts): Promise<Buffer>
}
```
Quy tắc: có lỗi và `dryRun=false` thì ném `BadRequestException({ message, errors })` và không commit. Mã lỗi gồm `MISSING_HEADER`, `REQUIRED`, `INVALID_NUMBER`, `INVALID_DATE`, `INVALID_ENUM`, `OUT_OF_RANGE`, `DUPLICATE`, `TOO_MANY_ROWS`, `INVALID_FILE`, `BUSINESS`.

Bảo mật và đồng thời:
- Upload: `limits.fileSize` cùng `fileFilter` theo đuôi file và mimetype (AC-6).
- Lỗi đọc file: ghi `Logger` phía server, client chỉ nhận thông điệp chung.
- Ghi DB, khóa `pessimistic_write` và audit log thuộc hook `commit` của module (lõi không đụng DB).

Rollback: chỉ thêm file mới, cộng thêm vài dòng export trong `index.ts`. Hoàn tác bằng cách xóa `import/` và gỡ export.

## 📋 Task Breakdown 3 Cấp & DoD

Phase 1 (Database): N/A, không có thay đổi schema.

### Phase 2: API Core
**2.1 Types và hằng số**
- [x] **2.1.1 Định nghĩa type và hằng số import** · P0
  - Files: `[NEW]` `import/xlsx-import.types.ts`, `import/xlsx-import.constants.ts`
  - DoD: đủ type như contract ở trên, không có `any` trong API public.
  - Verification: `bunx tsc --noEmit`

**2.2 Helper và service trừu tượng** (mỗi task 1 file kèm spec)
- [x] **2.2.1 cell-value.helper**: chuẩn hóa richText, formula, hyperlink, Date; số VN; ngày `dd/MM/yyyy` hoặc serial; boolean `x/có/yes/1`; enum. Verification: jest cell-value.
- [x] **2.2.2 header-locator.helper**: quét `headerScanRows` (mặc định 20), so khớp header sau khi bỏ dấu, hoa thường và ký tự `(*)`; trả `colIndex` và danh sách cột bắt buộc còn thiếu. Verification: jest header-locator (fixture header ở dòng 1 và dòng 9 kiểu sao kê).
- [x] **2.2.3 row-parser.helper**: duyệt dòng sau header, bỏ dòng trống, áp `stopWhen`, chặn `maxRows`, gom lỗi theo từng ô, kiểm `uniqueBy`. Verification: jest row-parser (nhiều lỗi trên nhiều dòng phải được trả đủ).
- [x] **2.2.4 workbook-reader.helper**: xlsx bằng `wb.xlsx.load`, csv bằng `wb.csv.read` qua PassThrough (cùng cách BOM đang làm); chọn sheet theo `sheetName` hoặc sheet đầu; file hỏng ném `INVALID_FILE`. Verification: jest workbook-reader.
- [x] **2.2.5 template-builder.helper**: header có `(*)`, độ rộng cột, freeze, dataValidation list cho enum, dòng ví dụ, sheet tham chiếu `{ name, columns, rows }`, ghi chú cột. Verification: jest template-builder (sinh rồi đọc lại bằng exceljs).
- [x] **2.2.6 upload-options.helper**: `xlsxImportUploadOptions({ maxBytes? })` trả `{ limits: { fileSize }, fileFilter }`. Verification: jest upload-options.
- [x] **2.2.7 abstract-xlsx-import.service**: `run` (đọc, parse, validateBusiness, rồi trả preview hoặc commit), `buildTemplate`; dùng `Logger`. Spec dùng một lớp con test (dòng BOM giả): dry-run không gọi commit; có lỗi thì ném 400 kèm `errors`; hợp lệ thì commit đúng một lần. Verification: jest abstract-xlsx-import.

**2.3 Barrel**
- [x] **2.3.1 Export qua `src/v2/core/xlsx-core/index.ts`** · Verification: `bunx tsc --noEmit`

### Phase 3: QC
- [x] **3.1.1 Kiểm cấu trúc**: `node --test plop-helpers/apiCoreLayout.test.mjs`, `bunx jest src/v2/core/xlsx-core`, `bun .agents/skills/erp-api-structure/scripts/scan-oversized-files.ts --strict`. Sau đó commit, `git pull --rebase github-industries erp-master`, push và xác nhận CI xanh (chỉ khi anh yêu cầu commit).
- [x] **3.2.1 Module Skill**: tạo `.agents/skills/modules/xlsx-core/SKILL.md` (description một dòng, contract, bảng use case → field, hướng dẫn một module kế thừa, danh sách module cũ sẽ chuyển: BOM, bank, cash); chạy `/sync-agents`; chạy `bash .agents/scripts/validate-agent-system.sh`.

## Verification tổng
- `bunx jest src/v2/core/xlsx-core` phải PASS (bao gồm spec chart sẵn có).
- `bunx tsc --noEmit` phải PASS.
- Test layout lõi phải PASS.
- Không cần smoke E2E vì không có endpoint hay DB. Smoke sẽ chạy khi module đầu tiên chuyển sang lõi.

## ⏸️ Session Checkpoint (2026-12-01)
- **Active Task**: None — xong 2.1.1 → 3.2.1 (trừ commit/push, chờ user yêu cầu)
- **Bằng chứng**: `bunx jest src/v2/core/xlsx-core` 10 suites / 105 tests PASS; `bunx tsc --noEmit` PASS; `bun test plop-helpers/apiCoreLayout.test.mjs` 4/4 PASS (file dùng `bun:test`, không chạy bằng `node --test`); eslint `--max-warnings=0` + prettier `--check` trên xlsx-core sạch; `scan-oversized-files --strict` exit 0.
- **Chưa làm**: `/sync-agents` (repo không có `sync-agents.sh`/`gen-module-map.sh`, module-map chưa có dòng `xlsx-core`); commit/push; CI.
- **Git**: `[MODIFY] src/v2/core/xlsx-core/index.ts`, `[NEW] src/v2/core/xlsx-core/import/*` (9 file + 7 spec), `[NEW] .agents/skills/modules/xlsx-core/SKILL.md`, `[NEW] .agents/plans/xlsx-import-core/`.
