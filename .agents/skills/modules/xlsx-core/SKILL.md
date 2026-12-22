---
name: xlsx-core
description: Lõi base-only src/v2/core/engines/xlsx cho Excel - helper chart/dashboard khi export và bộ import dùng chung (schema cột, dò header, ép kiểu VN, gom lỗi theo dòng, dry-run, template, upload an toàn, AbstractXlsxImportService)
---

# xlsx-core (erp-api)

Lõi `src/v2/core/engines/xlsx/`, barrel `@/v2/core/engines/xlsx`. Chỉ chứa type, helper thuần và service trừu tượng: không entity, controller, bảng DB, không truy cập DB.

- `charts/`: chèn chart, dựng sheet Dashboard cho export (dùng ở cases-garage, kgara-api-core).
- `import/`: lõi import Excel/CSV, thêm ngày 2026-12-01. Plan: `.agents/plans/xlsx-import-core/implementation_plan.md`.

## 1. Import: thành phần

| File | Export chính | Vai trò |
| :--- | :--- | :--- |
| `xlsx-import.types.ts` | `ImportColumnDef`, `ImportSchema`, `ImportRowError`, `ImportPreview`, `ImportCommitOutcome`, `ImportUploadedFile`, `ImportTemplateOptions` | Contract |
| `xlsx-import.constants.ts` | `XLSX_IMPORT_MAX_BYTES` (10 MB), `XLSX_IMPORT_MAX_ROWS` (5000), `XLSX_IMPORT_HEADER_SCAN_ROWS` (20), `ImportErrorCode` | Mặc định, mã lỗi |
| `cell-value.helper.ts` | `normalizeCellValue`, `parseImportNumber`, `parseImportDate`, `parseImportBoolean`, `coerceCell`, `stripVietnamese` | Ép kiểu một ô |
| `header-locator.helper.ts` | `locateHeader`, `normalizeHeaderText` | Tìm dòng header theo tên/alias |
| `row-parser.helper.ts` | `parseImportRows` | Parse cả sheet, gom mọi lỗi |
| `workbook-reader.helper.ts` | `readImportWorkbook`, `XlsxImportFileError`, `importFileExtension` | Đọc `.xlsx` / `.csv` |
| `template-builder.helper.ts` | `buildImportTemplate`, `IMPORT_TEMPLATE_LIST_SHEET` | Sinh file mẫu |
| `upload-options.helper.ts` | `xlsxImportUploadOptions`, `xlsxImportFileFilter` | Tùy chọn Multer (security-baseline mục 4) |
| `abstract-xlsx-import.service.ts` | `AbstractXlsxImportService<T, TCtx, TResult>` | Điều phối preview / commit |

## 2. Quy ước đã chốt

- **Header**: quét `headerScanRows` dòng đầu và chọn dòng khớp nhiều cột nhất. Khi so khớp, bỏ dấu tiếng Việt, mọi phần trong ngoặc (`(*)`, `(đã đối chiếu)`), `*` và `:`, đồng thời không phân biệt hoa thường. Cột được tìm theo tên nên thứ tự cột tự do. Thiếu cột `required` trả `MISSING_HEADER`.
- **Số**: nhận `1.234.567`, `1,234,567`, `1.234,5`, `1,234.5`, `(1.000)` (số âm), có hoặc không có hậu tố `đ`/`VND`. Riêng chuỗi chỉ có một dấu phân cách theo sau đúng 3 chữ số (`1.234`) thì hiểu là phân cách nghìn.
- **Ngày**: lõi hiểu giờ trong file là giờ Việt Nam (+07:00), cùng quy ước với `bank-transactions-core/parsers/date-parser.ts`. Nhận Date của exceljs (lõi trừ 7 giờ), serial Excel (số hoặc chuỗi 5 chữ số), `dd/MM/yyyy [HH:mm[:ss]]`, `dd-MM-yyyy`, `yyyy-MM-dd`, `dd/MM/yy` (00–29 → 20xx, 30–99 → 19xx), dấu phân cách lặp (`26//11/2025`). Ngày không tồn tại như `31/02` bị từ chối.
- **Boolean**: nhận `x / có / yes / y / 1 / true` và `không / no / n / 0 / false / sai`.
- **Enum**: so khớp không phân biệt hoa thường và trả về đúng giá trị khai báo trong `enumValues`.
- **Thứ tự xử lý một ô**: chuẩn hóa → `required` → ép kiểu → min/max/maxLength → `transform`. Khi mọi ô của dòng đã hợp lệ, `validate(value, row)` mới chạy.
- **Cảnh báo** (thêm 2026-12-01): cột `onInvalid: 'warn'` sai kiểu/ràng buộc/`validate` → giá trị `null`, ghi `warnings` (severity `warning`, theo thứ tự cột) và text gốc vào `ImportParsedRow.invalid[key]`; ô trống của cột `required` luôn là lỗi. `validate` không chạy với giá trị `null`. `validateBusiness` trả `severity: 'warning'` → vào `warnings`, không loại dòng. Cảnh báo không chặn commit. Không trả `invalid` ra client.
- **Bản vá từ giao diện** (2026-12-01): `ImportOverrides { cells, skipRows }` đọc bằng `parseImportOverrides(json, schema)` (chỉ key trong schema, giá trị chuỗi/null ≤ 2000 ký tự, ≤ `maxRows` dòng; sai → `ImportOverridesError`). `parseImportRows(sheet, schema, overrides)` thay giá trị ô trước khi ép kiểu (cả cột vắng trong file), bỏ dòng `skipRows` (không tính tổng, không kiểm trùng). Lỗi/cảnh báo có `key` cột; lỗi `DUPLICATE` gắn cột `uniqueBy[0]`. Preview có `issueRows` (text thô `cellDisplayText`, ngày dạng `dd/MM/yyyy`) và `skippedRows`; `run(file, { overrides })`.
- **Dòng**: dòng mà mọi cột đã khai báo đều trống thì bỏ qua. `stopWhen(raw)` dùng để dừng đọc (raw đánh số cột từ 1). Vượt `maxRows` thì báo `TOO_MANY_ROWS` và dừng. `uniqueBy` không phân biệt hoa thường; dòng trùng báo `DUPLICATE`, kèm số dòng xuất hiện đầu tiên.
- **CSV**: đọc UTF-8 và bỏ BOM. Exceljs không được tự đoán ngày (`map` giữ nguyên chuỗi).
- **Lỗi file**: `XlsxImportFileError` mang thông điệp an toàn để trả client. Nguyên nhân gốc chỉ được service log bằng `logger.warn`.

## 3. Luồng `AbstractXlsxImportService`

```
preview(file, ctx) : readImportWorkbook → parseImportRows → validateBusiness(rows, ctx) → summarize(rows, ctx) → ImportPreview { …, warnings, warningCount, summary? }
run(file, { dryRun, ctx }):
  dryRun            → ImportPreview (dryRun: true)
  errorCount > 0    → 400 { message: "File có N lỗi, chưa ghi dữ liệu nào", errors }
  hết lỗi           → commit(rows, ctx) đúng 1 lần → { preview, result }
buildTemplate(opts) : buildImportTemplate(schema, opts)
```

- Lỗi nghiệp vụ có `row > 0` sẽ loại dòng đó khỏi `rows`. `errors` được sắp theo số dòng.
- Hook `commit` tự lo transaction (`QueryRunner`), khóa `pessimistic_write` khi trừ kho hoặc sổ quỹ, audit, và xóa mềm.
- Khi đọc file không có dòng hợp lệ nào, `validateBusiness` không được gọi.

## 4. Cách module dùng (mẫu)

```ts
@Injectable()
export class BomLinesImportService extends AbstractXlsxImportService<BomLineRow, { userId: string }, { inserted: number }> {
  protected readonly schema: ImportSchema<BomLineRow> = {
    sheetName: 'Template', uniqueBy: ['sku'],
    columns: [
      { key: 'sku', header: 'Mã linh kiện', aliases: ['SKU'], type: 'string', required: true, transform: (v) => String(v).toUpperCase(), example: 'VT-A' },
      { key: 'qtyRequired', header: 'Số lượng', type: 'number', required: true, min: 0.0001, example: 1 },
    ],
  };
  constructor(private readonly dataSource: DataSource) { super(); }
  protected async validateBusiness(rows) { /* SELECT ... WHERE sku = ANY($1) rồi trả ImportRowError code BUSINESS */ }
  protected async commit(rows, ctx) { /* QueryRunner transaction */ }
}

// controller
@Post('import')
@UseInterceptors(FileInterceptor('file', xlsxImportUploadOptions()))
importLines(@UploadedFile() file: Express.Multer.File, @Query() q: ImportQueryDto, @CurrentUser() u) {
  return this.importService.run(file, { dryRun: q.dryRun, ctx: { userId: u.id } });
}
```

Trong đó `ImportQueryDto` là DTO của module (`@IsOptional() @IsBoolean() @Type(() => Boolean) dryRun`). Lõi không cung cấp DTO và route.

## 5. Use case → field (quy tắc lõi đa ngành)

| Use case | Header lệch dòng | Alias | Enum | Ngày / số VN | uniqueBy | stopWhen | validateBusiness |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Dòng BOM | | ✓ | ✓ | số | SKU | | SKU tồn tại |
| Sao kê ngân hàng / sổ quỹ | ✓ | ✓ | | ✓ | số tham chiếu | "TỔNG PHÁT SINH" | trùng giao dịch cũ |
| Danh mục vật tư / đối tác | | ✓ | ✓ | | mã | | mã đã có |
| Số dư đầu kỳ / công nợ | | ✓ | | ✓ | mã + kỳ | | đối tác tồn tại |
| Nhân sự, bệnh nhân, thiết bị bảo hành (ngoài ERP) | | ✓ | ✓ | ✓ | CCCD / serial | | tồn tại |

## 6. Hiện trạng và việc tiếp theo

- Module đầu tiên dùng `import/`: `employees-management` (`/api/v2/employees/import`, xem skill `employees-core` mục 3b). Các import cũ vẫn tự viết riêng, chưa chuyển:
  - `bom-core`: `POST import/parse`, `GET import/template`. Hiện chỉ báo lỗi đầu tiên và upload chưa có `limits`.
  - `bank-transactions-core`: `POST transactions/import`, parser TCB/BIDV/Cash. Upload chưa có `limits`.
  - `bank-transactions-core/utils/cash-sheet-reader.ts`: dùng cho script.
- Chỉ chuyển một module sang lõi khi user ra lệnh riêng. Lúc đó cần chốt lại shape lỗi 400 với Web.
- Test: `bunx jest src/v2/core/engines/xlsx`.
