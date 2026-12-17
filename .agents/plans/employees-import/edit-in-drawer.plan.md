# Sửa lỗi ngay trong drawer import nhân viên: Kế Hoạch Triển Khai (erp-api + erp-web)

## Context
Hiện nay, nếu file còn lỗi (ví dụ file BHXH Greenway: dòng 131 trùng CCCD với dòng 49) thì user phải sửa Excel rồi chọn lại file. Anh muốn user **sửa ngay trên drawer** để import nhanh.

Anh đã chốt:
- Chỉ dòng có lỗi hoặc cảnh báo mới sửa được: ô lỗi thành ô nhập, mỗi dòng có nút **"Bỏ qua dòng"**.
- Ô "Nơi làm việc" dùng **dropdown chi nhánh**.

Track: N/A · Structure: /erp-api-structure + /erp-ui-structure · Plane: không theo dõi (phiên không có công cụ Plane) · Consistency Check: đạt

## Thiết kế (không lưu tạm trên server)
File gốc vẫn là nguồn dữ liệu. Web giữ `File` trong bộ nhớ, mỗi lần kiểm tra hoặc ghi gửi lại **file + bản vá** (`overrides`, JSON trong field multipart) tới **đúng endpoint cũ** `POST /api/v2/employees/import?dryRun=`. Server áp bản vá vào giá trị thô trước khi ép kiểu, rồi chạy lại toàn bộ kiểm tra cũ. Không tin dữ liệu sửa từ client, không thêm bảng hay bộ nhớ tạm.

```
overrides = { cells: { "<rowNumber>": { "<columnKey>": "<giá trị mới>" | null } }, skipRows: [131] }
```

```mermaid
graph LR
  W["Drawer: sửa ô / bỏ qua dòng"] -->|file + overrides, dryRun=true| A["POST /import"]
  A --> C["xlsx-core: parse sheet + áp overrides + bỏ dòng skip"]
  C --> V["validate cũ: kiểu, CCCD, trùng, chi nhánh, ngày"]
  V -->|preview + issueRows (giá trị thô dòng lỗi)| W
  W -->|hết lỗi: file + overrides, dryRun=false| A
```

## Phase 1: Lõi xlsx-core (tương thích ngược)
- `xlsx-import.types.ts`:
  - `ImportOverrides { cells?: Record<number, Partial<Record<key, string | null>>>; skipRows?: number[] }`.
  - `ImportRowError.key?` (field của cột, để web biết ô nào cần sửa).
  - `ImportRawRow { rowNumber; values: Record<key, string> }`.
  - `ImportPreview` có thêm `issueRows: ImportRawRow[]` (giá trị thô, đã áp bản vá, của các dòng có lỗi hoặc cảnh báo) và `skippedRows: number[]`.
  - `ImportRunOptions.overrides?`.
- `row-parser.helper.ts`: `parseImportRows(sheet, schema, overrides?)`:
  - Dòng nằm trong `skipRows` bị bỏ qua: không tính vào `totalRows`, không kiểm trùng.
  - Ô có bản vá lấy giá trị bản vá thay giá trị file. Cột không có trong file vẫn vá được.
  - Mọi lỗi theo ô có thêm `key`.
  - Lỗi `DUPLICATE` có `column` và `key` của cột `uniqueBy` đầu tiên, để sửa được CCCD.
  - Ghi lại text thô theo `key` của từng dòng để dựng `issueRows`.
- `import-overrides.helper.ts` (mới): `parseImportOverrides(json, schema, maxRows)`. Ném lỗi có kiểm soát khi:
  - JSON hỏng.
  - Key không thuộc schema.
  - Số dòng vá vượt `maxRows`.
  - Giá trị dài quá 2000 ký tự, hoặc không phải chuỗi/null.
  - `rowNumber` không phải số nguyên dương.
- `abstract-xlsx-import.service.ts`:
  - `preview(file, ctx, overrides?)` và `run(..., { overrides })` truyền bản vá xuống parser.
  - Dựng `issueRows` từ số dòng có lỗi hoặc cảnh báo, kể cả lỗi nghiệp vụ.
- Spec cho cả 4 phần trên.

## Phase 2: API employees-management
- `employee-import.controller.ts`:
  - Đọc thêm `@Body('overrides') overrides?: string` (multipart).
  - Gọi `parseImportOverrides(overrides, EMPLOYEE_IMPORT_SCHEMA)`; sai thì trả 400.
  - Quyền giữ nguyên (CREATE + UPDATE).
- `employee-import.mapper.ts` (`toImportPreviewResponse`):
  - Thêm `issueRows`, gồm **CCCD đầy đủ** của các dòng lỗi để sửa. Đây là dữ liệu chính user vừa upload, chỉ người có quyền sửa mới gọi được.
  - Thêm `skippedRows`.
  - `rows` (dòng hợp lệ) vẫn che CCCD.
- `planEmployeeRow`: lỗi nghiệp vụ gắn `key` (`branchCode`, `statusText`; lỗi ngày gắn `leaveDate`). Matcher gắn `key: 'employeeCode'`.
- Spec: controller (overrides hợp lệ/hỏng, skip), service (vá CCCD dòng trùng thì hết lỗi rồi commit được; skip dòng thì không ghi dòng đó).
- Smoke `employees-import.smoke.mjs` thêm bước:
  1. Gửi file có 2 dòng trùng CCCD: dry-run báo 1 lỗi.
  2. Gửi lại kèm overrides sửa CCCD: 0 lỗi.
  3. Commit: tạo đủ 2 nhân viên.
  4. Gửi lại với `skipRows`: dòng bị bỏ qua không được ghi.

## Phase 3: Web (core/employees)
- DTO: thêm `key`, `issueRows`, `skippedRows`; kiểu `EmployeeImportOverrides`.
- API: `importPreview(file, overrides?)` và `importCommit(file, overrides?)` gửi `fields: { overrides: JSON.stringify(...) }` qua `postV2Multipart` (đã hỗ trợ `fields`).
- Hook `useEmployeeImportDrawer`:
  - State `edits` (`cells`, `skipRows`) và `dirty`: có sửa nhưng chưa kiểm tra lại.
  - `editCell(row, key, value)`, `toggleSkip(row)`, `recheck()` (gọi dry-run với file + edits).
  - Commit gửi cùng edits.
  - `canSubmit` yêu cầu `!dirty && errorCount === 0`.
  - Chọn file khác thì xóa edits.
- Molecule `employee-import-issues-table`:
  - Thêm cột **"Sửa"**:
    - `branchCode`: `V2Combobox` chọn mã chi nhánh, có lựa chọn "Để trống" (dùng `useEmployeeBranchOptionsQuery`).
    - `gender`: chọn Nam / Nữ / Khác.
    - Ngày: `V2Input` với placeholder `dd/MM/yyyy`.
    - Ô khác: `V2Input`.
  - Giá trị ban đầu lấy từ `issueRows`; ô đã sửa có viền nhấn.
  - Thêm cột **"Bỏ qua"**: toggle bỏ qua dòng (dòng bị bỏ qua làm mờ).
  - Lỗi không gắn ô (cấp file) thì không cho sửa.
- Footer drawer: thêm nút **"Kiểm tra lại (N thay đổi)"**, hiện khi `dirty`. "Xác nhận import" bị khóa khi còn thay đổi chưa kiểm tra.
- Summary hiện số dòng bỏ qua. Hộp xác nhận ghi rõ "bỏ qua N dòng".
- Locale vi/en: `v2.employees.import.edit*`, `skip*`, `recheck*`.
- Test:
  - Bảng lỗi: sửa ô, toggle bỏ qua.
  - Drawer: sửa CCCD → kiểm tra lại gọi API kèm overrides → hết lỗi → import gửi overrides; còn thay đổi chưa kiểm tra thì khóa import.
  - Story cập nhật.
- E2E `employees-import.e2e.mjs`: file trùng CCCD → sửa CCCD trên drawer → Kiểm tra lại → Xác nhận import → có 2 nhân viên. Thêm ca bỏ qua dòng.

## File chính
- API:
  - `src/v2/core/xlsx-core/import/{xlsx-import.types,row-parser.helper,abstract-xlsx-import.service}.ts`
  - `src/v2/core/xlsx-core/import/import-overrides.helper.ts` (mới)
  - `src/v2/modules/employees-management/{controllers/employee-import.controller,import/employee-import.mapper,import/employee-import.matcher}.ts`
  - `test/smoke/employees-import.smoke.mjs`
- Web:
  - `src/v2/core/employees/{api/employeesApi.ts,api/employeeApi.type.ts,api/dtos/employeeImport.dto.ts}`
  - `drawers/EmployeeImportDrawer.{hook,view,type}.ts(x)`
  - `components/molecules/employee-import-issues-table/*`
  - `employees.locale.ts`
  - `e2e/employees-import.e2e.mjs`
- Skill: `xlsx-core`, `employees-core` (API + web).

## Task Breakdown
- [ ] 1.1.1 Types + `import-overrides.helper` · `bunx jest src/v2/core/xlsx-core/import/import-overrides`
- [ ] 1.1.2 row-parser: overrides, skip, `key`, duplicate column, thu thập raw · jest row-parser
- [ ] 1.1.3 abstract service: truyền overrides, `issueRows`, `skippedRows` · jest abstract
- [ ] 2.1.1 mapper/matcher gắn `key`; response `issueRows` · jest import/
- [ ] 2.2.1 controller field `overrides` + spec · jest controller
- [ ] 2.3.1 Smoke thêm bước overrides/skip · `bun run test:smoke:employees-import` (API chạy lại theo port 3000)
- [ ] 3.1.1 Web DTO/API overrides + test · vitest employeesApi
- [ ] 3.2.1 Hook: edits, dirty, recheck, skip · vitest drawer
- [ ] 3.2.2 Bảng lỗi: cột Sửa/Bỏ qua (input, combobox chi nhánh) + story + test · vitest issues-table
- [ ] 3.2.3 Drawer footer "Kiểm tra lại", summary bỏ qua, locale · vitest drawer
- [ ] 3.3.1 E2E sửa CCCD + bỏ qua dòng · `bun run e2e:employees-import`
- [ ] 3.4.1 Cập nhật skill; type check, eslint, prettier, scan kích thước file cả 2 repo
- [ ] 4.1 Commit/push (chỉ khi anh yêu cầu)

## Rủi ro và lưu ý
- Gửi lại cả file mỗi lần kiểm tra. File dưới 10 MB và vài trăm dòng thì chạy nhanh. Không lưu file trên server.
- `issueRows` chứa CCCD đầy đủ của dòng lỗi; không log, không lưu.
- Contract response chỉ thêm field mới, client cũ không bị ảnh hưởng.

## Verification
- API: jest xlsx-core + employees-management; smoke import (gồm vá và bỏ qua dòng); smoke employees cũ.
- Web: type check, vitest employees, E2E trên `localhost:5173` với API port 3000.
- Thử bằng file BHXH thật (chỉ dry-run): bỏ qua dòng 131, hoặc vá CCCD dòng 131, thì `errorCount = 0`.
