# Import Excel nhân viên (employees-management): Kế Hoạch Triển Khai (erp-api + erp-web)

## Context
Trang `/employees-management` hiện chỉ có nút thêm từng nhân viên. Greenway có danh sách nhân sự BHXH 135 người dạng Excel (`~/Documents/Danh sach nhan su BHXH _ 2025-2026 _ GREENWAY _ 20261123 - Copy.xlsx`) cần đưa vào hệ thống. Đây là module đầu tiên dùng lõi import mới `src/v2/core/xlsx-core/import`.

Khảo sát file mẫu (sheet `DS nhan su 2025-2026`, header ở **dòng 5**, dòng 4 là dòng nhóm cột bị merge):
- Cột trong file: `STT | Họ và tên | Số CCCD (đã đối chiếu) | Ngày sinh | Giới tính | Mã số BHXH | Nơi làm việc | Chức vụ | Ngày vào làm | Ngày nghỉ việc | Tình trạng (10/2026) | HĐ học việc | HĐ thử việc | HĐLĐ | File HĐ/CCCD… | HỒ SƠ CẦN BỔ SUNG`. Ngoài ra có một sheet ẩn tên `Ho so can bo sung`, import bỏ qua sheet này.
- Dữ liệu bẩn:
  - CCCD: 67 dòng có 12 số hợp lệ; các dòng còn lại ghi `[CẦN BỔ SUNG: CCCD]` hoặc `[CẦN KIỂM TRA: …]`.
  - Ngày lưu dạng chuỗi `dd/MM/yyyy`, có dòng năm 2 chữ số (`30/06/26`), có dòng là serial Excel dạng chuỗi (`45900`), có dòng thừa dấu (`26//11/2025`).
  - Ngày nghỉ có dạng `Đã nghỉ 22/07` (thiếu năm).
  - Nơi làm việc nhận `ĐT`, `LVL` hoặc `LVL/ĐT`.
- DB thực tế (truy vấn chỉ đọc, `SELECT current_database()`): **`erp_greenway_staging`**. Bảng `employees_management` đang có 0 dòng. `branches_management` có `ĐT` (Đào Trí), `LVL` (Lê Văn Lương), `PQ`. Không cần đổi schema; trường nào thiếu cột riêng thì lưu vào `extra_data` (jsonb).

Quyết định của anh:
1. Ô tùy chọn sai thì **cảnh báo và để trống**, không chặn import. Chỉ chặn khi sai cột bắt buộc hoặc vi phạm quy tắc nghiệp vụ.
2. Nhân viên trùng CCCD với người đã có thì **cập nhật**.
3. Phạm vi gồm **API + Web**.

Track: N/A · Structure: /erp-api-structure + /erp-ui-structure · Plane: không theo dõi (phiên không có công cụ Plane) · Consistency Check: đạt

## 📝 Spec
- **Phạm vi**:
  - Mở rộng lõi xlsx-core: thêm cảnh báo, ngày năm 2 chữ số / serial dạng chuỗi / thừa dấu phân cách, bỏ phần ngoặc khi so header.
  - Endpoint import và template cho nhân viên.
  - Web: nút Import, bước xem trước, xác nhận.
  - Spec, smoke, Module Skill.
- **Ngoài phạm vi**:
  - Import hợp đồng thành bảng riêng; nội dung các cột hợp đồng chỉ lưu dạng text trong `extra_data`.
  - Liên kết tài khoản.
  - Import nền (job).
  - Sửa BOM và bank.

Tiêu chí chấp nhận:
- `AC-1` Lõi: cột khai báo `onInvalid: 'warn'` khi sai thì lấy giá trị `null`, ghi vào `warnings` và không chặn. Lỗi do `validateBusiness` trả `severity: 'warning'` cũng vào `warnings`. Preview có thêm `warnings` và `warningCount`. Chạy thật chỉ bị chặn bởi `errors`.
- `AC-2` Lõi:
  - Nhận `dd/MM/yy` (00–29 hiểu là 20xx, 30–99 là 19xx theo quy ước của Excel), chuỗi 5 chữ số là serial Excel, và dấu phân cách lặp (`26//11/2025`).
  - Header bỏ phần trong ngoặc khi so khớp, ví dụ `Số CCCD (đã đối chiếu)` khớp với `Số CCCD`.
- `AC-3` `GET /api/v2/employees/import/template`: tải file mẫu, có sheet tham chiếu "Chi nhánh" (mã, tên).
- `AC-4` `POST /api/v2/employees/import?dryRun=true`, gửi multipart `file`. Trả bản xem trước gồm `summary { toCreate, toUpdate }`, `errors` và `warnings`. CCCD trong response luôn được che. Không ghi DB.
- `AC-5` `POST /api/v2/employees/import` (chạy thật):
  - Mọi thứ chạy trong 1 transaction.
  - Dòng mới được sinh mã `NV-xxx` nối tiếp.
  - Dòng trùng CCCD với nhân viên chưa xóa thì cập nhật các ô có giá trị và giữ mã cũ.
  - Còn `errors` thì trả 400 và không ghi gì.
- `AC-6` Map nghiệp vụ:
  - Tình trạng `Đang làm` → `ACTIVE`; bắt đầu bằng `Đã nghỉ` hoặc `Nghỉ` → `INACTIVE`.
  - Ngày nghỉ trống hoặc sai thì lấy ngày trong ngoặc của cột Tình trạng nếu có.
  - Nơi làm việc khớp `branches_management.code` (chưa xóa); không khớp (ví dụ `LVL/ĐT`) thì cảnh báo và để trống chi nhánh.
  - Giới tính, mã BHXH, các cột HĐ, file hồ sơ, hồ sơ cần bổ sung được lưu vào `extra_data`.
  - Ô bị cảnh báo được lưu giá trị gốc vào `extra_data.importRaw`.
- `AC-7` Lỗi chặn import:
  - Thiếu họ tên.
  - Trùng CCCD ngay trong file.
  - Ngày sinh ở tương lai.
  - Ngày nghỉ trước ngày vào làm.
- `AC-8` Bảo mật:
  - Quyền `EMPLOYEES:CREATE` cho import, `EMPLOYEES:READ` cho template.
  - Upload dùng `xlsxImportUploadOptions()`.
  - Không trả CCCD đầy đủ, không echo giá trị gốc của ô sai trong response.
- `AC-9` Web:
  - Nút "Import Excel" trên toolbar.
  - Modal gồm: chọn file, tải mẫu, xem trước (bảng kèm số tạo mới/cập nhật/lỗi/cảnh báo), "Xác nhận import".
  - Còn lỗi thì không cho xác nhận.
  - Thành công thì refresh danh sách.
- `AC-10` Với file mẫu thật, dry-run chạy trên `erp_greenway_staging`: 0 lỗi chặn hoặc chỉ ra lỗi thật; tạo mới 135; cảnh báo khoảng 68 CCCD và 6 nơi làm.

| AC | Task | Verification |
| :--- | :--- | :--- |
| AC-1, AC-2 | 1.1.1–1.1.3 | `bunx jest src/v2/core/xlsx-core` |
| AC-6, AC-7 | 2.1.1, 2.2.1, 2.2.2 | `bunx jest src/v2/modules/employees-management/import` |
| AC-3, AC-4, AC-5, AC-8 | 2.2.3, 2.3.1 | jest controller/service spec + smoke `test:smoke:employees-import` |
| AC-9 | 4.x | type check web + Playwright/thao tác tay |
| AC-10 | 3.1.2 | script dry-run file mẫu (chỉ đọc) |

## ⚠️ User Review Required
- **DB của `.env` là `erp_greenway_staging`**, không phải DB master. Smoke tạo và xóa mềm dữ liệu `SMI<tag>` trên DB này. Import thật file mẫu (135 người, dữ liệu cá nhân thật) chỉ làm khi anh xác nhận riêng; mặc định em chỉ chạy dry-run.
- Response và log không chứa CCCD đầy đủ. Giá trị gốc của ô bị cảnh báo chỉ lưu trong `extra_data.importRaw` (ví dụ `[CẦN KIỂM TRA: …]` có thể chứa số CCCD).
- Contract lõi xlsx-core có thêm field nhưng tương thích ngược, vì chưa có module nào khác dùng lõi.

## ❓ Open Questions
- [ ] Cột "Phòng ban" không có trong file mẫu. Em vẫn khai báo alias `Phòng ban`, file nào có cột này thì nhận.
- [ ] Ngày nghỉ dạng `Đã nghỉ 22/07` (thiếu năm): em đề xuất cảnh báo và để trống, không tự đoán năm.

## 🏛️ Thiết kế kỹ thuật

```mermaid
graph LR
  W["Web: ImportEmployeesModal"] -->|multipart file, dryRun| C["EmployeeImportController<br/>POST api/v2/employees/import"]
  C --> S["EmployeeImportService extends AbstractXlsxImportService"]
  S --> P["xlsx-core: read → locateHeader (dòng 5) → parse + warn"]
  S --> B["validateBusiness: chi nhánh theo code, CCCD đã có, quy tắc ngày"]
  B -->|dryRun| V["preview (CCCD che) + summary"]
  B -->|thật, không lỗi| T["commit: QueryRunner transaction<br/>insert mới (NV-xxx) / update theo CCCD"]
```

### Phase 1: Lõi xlsx-core (mở rộng, tương thích ngược)
- `xlsx-import.types.ts`:
  - `ImportColumnDef.onInvalid?: 'error' | 'warn'`.
  - `ImportRowError.severity?: 'error' | 'warning'`.
  - `ImportParsedRow.invalid?: Record<key, string>`: text gốc của ô bị cảnh báo.
  - `ImportParseResult` và `ImportPreview` có thêm `warnings` và `warningCount`.
  - `ImportPreview.summary?: Record<string, number>`.
- `cell-value.helper.ts`:
  - Năm 2 chữ số theo pivot 30.
  - Chuỗi `^\d{5}$` hiểu là serial Excel.
  - Regex chấp nhận dấu phân cách lặp `[/.-]+`.
- `header-locator.helper.ts`: `normalizeHeaderText` bỏ `\([^)]*\)`. Ngoặc `(*)` vẫn được bỏ như trước.
- `row-parser.helper.ts`: lỗi ép kiểu hoặc `validate` của cột `onInvalid: 'warn'` (trừ lỗi REQUIRED) cho ra giá trị `null`, ghi vào warnings và `invalid[key]`.
- `abstract-xlsx-import.service.ts`:
  - Kết quả `validateBusiness` có `severity: 'warning'` được đưa vào warnings và không loại dòng.
  - Thêm hook tùy chọn `summarize(rows, ctx)` để điền `summary`.

### Phase 2: API module employees-management
Các file mới đặt trong `src/v2/modules/employees-management/import/` (mỗi file kèm spec):
- `employee-import.schema.ts`:
  - Schema cột và alias: `Mã nhân viên`/`Mã NV`, `Họ và tên`/`Họ tên` (bắt buộc), `Số CCCD`/`CCCD`/`CMND`, `Ngày sinh`, `Giới tính`, `Mã số BHXH`/`Số BHXH`, `Nơi làm việc`/`Chi nhánh`/`Nơi làm`, `Chức vụ`/`Chức danh`, `Phòng ban`, `Số điện thoại`/`SĐT`, `Email`, `Ngày vào làm`, `Ngày nghỉ việc`/`Ngày nghỉ`, `Tình trạng`/`Trạng thái`, `HĐ học việc`, `HĐ thử việc`, `HĐLĐ`, `File HĐ/CCCD trong thư mục 3.2`, `Hồ sơ cần bổ sung`, `Ghi chú`.
  - CCCD: bỏ khoảng trắng, sai `NATIONAL_ID_PATTERN` thì cảnh báo; `uniqueBy: ['nationalId']`.
  - Các cột không bắt buộc dùng `onInvalid: 'warn'`.
- `employee-import.mapper.ts` (hàm thuần):
  - `resolveStatus(text, leaveDate)`.
  - `leaveDateFromStatus(text)` (đọc `(dd/MM/yyyy)` trong cột Tình trạng).
  - `toEmployeeFields(row, branchId)`.
  - `buildImportExtraData(row)`: các key `gender`, `socialInsuranceNo`, `contracts { apprenticeship, probation, labor }`, `documentFiles`, `missingDocuments`, `importRaw`, `importedAt`.
  - `toImportPreviewResponse(preview)`: che CCCD bằng `maskNationalId`, bỏ `invalid`.
- `employee-import.service.ts`: `EmployeeImportService extends AbstractXlsxImportService<EmployeeImportRow, EmployeeImportCtx, EmployeeImportResult>`.
  - `validateBusiness`:
    - Nạp chi nhánh bằng `SELECT id, code FROM branches_management WHERE is_deleted = false`. Cách này tránh import chéo module; ghi rõ lý do trong code.
    - Mã nơi làm không khớp thì cảnh báo.
    - Quy tắc ngày (dùng lại điều kiện trong `employee-dates.rules.ts`) vi phạm thì trả lỗi.
  - `summarize`: đếm CCCD đã có trong `employees_management` (chưa xóa) để ra `toUpdate`.
  - `commit`, chạy trong `dataSource.transaction`:
    - Tra lại chi nhánh và nhân viên theo CCCD trong transaction.
    - Sinh mã bằng `nextEmployeeCode` tăng dần, lấy mã gốc từ `findAllCodes` (đọc trong transaction).
    - Update thì gộp `extra_data` bằng `mergeExtraData`.
    - Lưu theo lô 100 dòng.
    - Lỗi unique (23505) dịch sang 409.
  - Trả `{ created, updated }`.
  - `buildEmployeeTemplate()`: thêm sheet tham chiếu "Chi nhánh".
- `dto/import-employees-query.dto.ts`: `dryRun?: boolean` (`@IsOptional() @IsBoolean()`, transform từ chuỗi `'true'`/`'false'`).
- `controllers/employee-import.controller.ts`: tách khỏi controller chính, vì controller chính đã 153 dòng.
  - `@Controller('api/v2/employees')` dùng chung guard với controller chính.
  - `GET import/template`: quyền READ, trả file `Mau_import_nhan_vien.xlsx`.
  - `POST import`: quyền CREATE, `@UseInterceptors(FileInterceptor('file', xlsxImportUploadOptions()))`.
  - Không đụng route `:id`, vì `import/template` có 2 segment nên không bị `:id` bắt nhầm.
- `employees-management.module.ts`: đăng ký thêm controller và provider `EmployeeImportService`.

### Phase 3: QC (API)
- Spec cho lõi, schema/mapper, service (mock DataSource/manager), controller (guard và quyền).
- `test/smoke/employees-import.smoke.mjs` cùng script `test:smoke:employees-import`. Smoke tự sinh xlsx bằng exceljs (dữ liệu giả, không dùng file thật). Các bước:
  1. Tải template.
  2. Dry-run: có cảnh báo, không ghi DB.
  3. Import thật.
  4. Import lại để kiểm tra trường hợp cập nhật.
  5. Gửi file lỗi để kiểm tra 400.
  6. Dọn dẹp bằng xóa mềm.
- Script dry-run cho file mẫu thật: `src/v2/modules/employees-management/scripts/dry-run-employee-import.ts`.
  - Nạp env bằng `load-script-env.ts`, gọi `EmployeeImportService.preview`.
  - Chỉ in số lượng, mã lỗi và cảnh báo theo dòng, không in CCCD.
  - Không có `--apply`.

### Phase 4: Web (erp-web, theo /erp-ui-structure + standardize-modal §9)
Web dùng các thành phần V2 có sẵn, không import code V1. Logic, UI và locale đặt trong core family `src/v2/core/employees/`; module chỉ thêm nút và overlay.
- **API**:
  - `api/employeeApi.type.ts`: thêm `importPreview(file)`, `importCommit(file)`, `downloadImportTemplate()` vào interface `EmployeeApi`.
  - `api/employeesApi.ts`:
    - `importPreview` và `importCommit` dùng `postV2Multipart` (`src/v2/shared/api/v2Multipart.ts`) gọi `${BASE}/import?dryRun=true|false`.
    - Template tải bằng `v2HttpClient.get(..., { responseType: 'blob' })`.
  - `api/dtos/`: type `EmployeeImportPreview`, `EmployeeImportIssue`, `EmployeeImportResult`.
  - Module: `src/v2/modules/employees-management/api/employeesManagementApi.ts` thêm hàm ủy quyền tương ứng.
- **Mutation**: `api/mutations/useEmployeeImportMutations.ts` gồm `preview` và `commit`.
  - Commit thành công thì `invalidateQueries({ queryKey: keys.all })` và hiện toast qua `useV2ToastStore`.
  - Lỗi dùng `extractV2ApiError`.
- **UI**: `components/organisms/employee-import-modal/` gồm `EmployeeImportModal.tsx`, `.type.ts`, `.hook.ts`, `index.ts`, `.stories.tsx` và test. Mỗi file `.tsx` dưới 180 dòng.
  - Modal là `V2Modal size="xl"`.
  - Bước 1:
    - `V2FileUpload` chỉ nhận `.xlsx/.csv`, tối đa 10 MB, 1 file.
    - Nút "Tải file mẫu" dùng `saveBlob` (`@/v2/core/export-jobs`).
    - Sau khi chọn file, tự gọi preview.
  - Bước 2:
    - Thẻ số liệu: tổng, tạo mới, cập nhật, lỗi, cảnh báo.
    - Molecule `employee-import-issues-table` (`V2StandardTable` dùng storage no-op, theo mẫu `InvoiceXmlImportFilesTable`): cột dòng, cột, mức độ, nội dung.
    - Tab xem các dòng hợp lệ (họ tên, CCCD đã che, chi nhánh, chức vụ, trạng thái).
  - Footer:
    - "Chọn file khác".
    - "Xác nhận import", khóa khi `errorCount > 0`. Bấm vào thì mở `V2ConfirmModal` "Import N nhân viên (tạo X, cập nhật Y)?".
    - Đóng modal khi đã có preview cũng phải qua confirm (quy tắc cancel cần confirm).
- **Locale**: thêm key `v2.employees.import.*` (vi + en) vào `employees.locale.ts`.
- **Page**: trong `EmployeesManagementPage.tsx`:
  - `actions` thêm `V2Button variant="outline"` có icon `FileSpreadsheet` và nhãn "Import Excel", chỉ hiện khi `state.canCreate`.
  - `overlays` thêm `EmployeeImportModal`.
  - State mở/đóng modal để trong `EmployeesManagementPage.hook.ts`.
- **Test**:
  - Test cho modal: preview có lỗi thì nút xác nhận bị khóa; commit thì gọi invalidate.
  - Cập nhật integration test của trang.
  - Playwright `e2e/employees-import.spec.ts`: upload file giả, chạy dry-run, xác nhận, rồi thấy nhân viên mới trong danh sách.

## 📋 Task Breakdown
- [x] 1.1.1 Lõi: types, cell-value (ngày), header normalize · `bunx jest src/v2/core/xlsx-core`
- [x] 1.1.2 Lõi: row-parser `onInvalid: 'warn'` · jest row-parser
- [x] 1.1.3 Lõi: abstract service (severity, summarize) · jest abstract
- [x] 2.1.1 `employee-import.schema.ts` + `employee-import.mapper.ts` · jest import/
- [x] 2.2.1 `EmployeeImportService.validateBusiness/summarize` · jest service
- [x] 2.2.2 `EmployeeImportService.commit` (transaction, sinh mã, upsert) · jest service
- [x] 2.2.3 Template · jest service
- [x] 2.3.1 DTO + `EmployeeImportController` + module · jest controller + `bunx tsc --noEmit`
- [x] 3.1.1 Smoke `employees-import.smoke.mjs` · `bun run test:smoke:employees-import` (API chạy lại theo PORT trong `.env`)
- [x] 3.1.2 Script dry-run file mẫu · chạy với `.env` (chỉ đọc)
- [x] 3.2.1 Cập nhật SKILL `employees-core` (mục import) và `xlsx-core` (warn, severity, summarize)
- [x] 4.1.1 Web API: type `EmployeeApi`, `employeesApi.ts`, DTO, ủy quyền ở module · `bun run type:check` (web)
- [x] 4.1.2 `useEmployeeImportMutations` · vitest hook
- [x] 4.2.1 Molecule `employee-import-issues-table` + story · vitest
- [x] 4.2.2 Organism `EmployeeImportModal` (+ `.hook.ts`, story, locale vi/en) · vitest modal
- [x] 4.3.1 Nút + overlay ở `EmployeesManagementPage` (+ hook) · vitest integration trang
- [x] 4.4.1 Playwright `e2e/employees-import.spec.ts` (web theo port API: 10001→5171…) · chạy e2e
- [ ] 5.1 Final gate: commit → pull --rebase → push cho cả 2 repo, CI xanh (chỉ khi anh yêu cầu)

## ⏸️ Session Checkpoint (2026-12-01)
- **Active Task**: None. Đã xong 1.1.1 → 4.4.1; còn 5.1 (commit/push, chờ anh yêu cầu).
- **Bằng chứng API** (DB `erp_greenway_staging`, API khởi động lại bằng `bun run start:dev` port 3000 vì `.env` không có PORT):
  - `bunx jest src/v2/modules/employees-management src/v2/core/xlsx-core src/v2/modules/users-management`: 35 suite / 256 test PASS.
  - `bunx tsc --noEmit` sạch; eslint `src` sạch; prettier sạch; `scan-oversized-files --strict` exit 0; `bun test plop-helpers/apiCoreLayout.test.mjs` 4/4.
  - Smoke `test:smoke:employees-import` 25/25; `test:smoke:employees` 37/37.
  - Dry-run file mẫu thật: 135 dòng, 134 hợp lệ, 1 lỗi thật (dòng 131 trùng CCCD dòng 49, hai người khác nhau), 93 cảnh báo.
- **Bằng chứng Web**: `bun run type:check` sạch; eslint `src` sạch; vitest employees core + module 9 file / 36 test PASS; `e2e:employees-import` 9/9 (web 5173, API 3000).
- **Chưa làm**: import thật file mẫu (chờ anh sửa lỗi trùng CCCD và xác nhận); `/sync-agents` (repo không có script); commit/push.
