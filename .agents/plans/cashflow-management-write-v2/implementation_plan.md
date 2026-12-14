# Dòng tiền V2 đợt 2: Nhập tay, Import sao kê, Xuất Excel (erp-api + erp-web)

## Context
Đợt 1 (KINDU-4173) mới cho V2 xem, sửa nhãn và link hóa đơn. Kế toán vẫn phải về V1 (`/cashflow`) để nhập tay, import sao kê và xuất Excel. Đợt này nối ba chức năng đó vào trang `/cashflow-management-v2` để tiến gần việc thay V1.

API V2 đã có sẵn cả ba (`POST manual`, `POST import`, `DELETE batch/:id`, `POST export/excel/background` + history + download + SSE). Việc chính là **web**, cộng một phần mở rộng API cho Excel (đưa hóa đơn link tra cứu vào file).

Track: T2 (V2 song song V1, V1 giữ nguyên) · Repo/branch: `erp-api`, `erp-web` · `erp-master` · Không có migration.
Structure: `/erp-api-structure` + `/erp-ui-structure` (Phần B) + `/standardize-drawer`
DB dev: `erp_demo` (chạy `SELECT current_database();` và báo anh trước khi ghi). API dev cổng 10003.
Plane: Story KINDU-4283, task KINDU-4284..4305 (module `cashflow-vouchers`, cycle "Phase: Cashflow Management Write V2 (2028-06-19)", tên `[cashflow-management-write] X.Y.Z`). Tiền lệ: KINDU-4040..4044 (API V2, đã xong), KINDU-4173..4190, 4195, 4203..4208, 4253, 4254 (UI V2 đợt 1). Đề xuất: Story mới trong module `cashflow-vouchers`, Cycle mới, liên kết tiền lệ.
Consistency Check: đạt (AC-1..AC-8 đều có task và verify)

## Hiện trạng đã đọc (evidence)
- API V2 ghi: `cashflow-management-command.controller.ts` (`manual`, `import` tối đa 5 file, `batch/:batchId`); mirror sang V1 cùng transaction; import khử trùng theo số tham chiếu hoặc thời điểm + tiền + diễn giải (`cashflow-import.service.ts`).
- API V2 xuất: `cashflow-management-export.controller.ts` + `cashflow-management-export.service.ts` dùng `buildStatementExcel` (25 cột như V1), job `export-jobs-bank-statements`, SSE processId `bank-statement-xlsx-export`.
- **Hạn chế Excel V2**: `EXPORT_NETOFF_SQL` (`helpers/cashflow-management-export.sql.ts`) chỉ lấy cấn trừ V1 (`erp_invoice_voucher_netoff`), **không** có link tra cứu `cashflow_invoice_links` (walkthrough đợt 1 ghi "Export Excel chưa kèm link-only").
- **Cơ chế xuất sẵn ở web V2**: `v2/modules/bank-statements/drawers/BankStatementExportDrawer*` (form, history, autoDownload, cột, `buildExportPayload`) + `v2/core/export-jobs` (`createExportJobApi`, `useExportJobProgress`, store). Hiện gắn cứng endpoint V1 `/api/v1/bank-transactions-core/export/excel/background` (`bankStatementExportApi.ts`) và payload `startDate/endDate`.
- Lệch tham số: V2 API lọc `date_from`/`date_to` (so sánh `v.trans_date`, `cashflow-management-query.service.ts#L106-L109`); drawer cũ gửi `startDate/endDate` kèm giờ. `date_to` dạng ngày trần sẽ cắt mất giao dịch trong ngày cuối.
- Web V2 nhập tay hiện chỉ có `cash-vouchers` (`CashVoucherDrawer`, gọi **V1** `transactions/manual`, chỉ sổ quỹ). Import V1 là `pages/finance/components/ImportStatementDrawer.tsx` (V1 `StandardFormDrawer`, 215 dòng, không dùng lại được trong `src/v2`).
- Tài nguyên V2 dùng lại: `V2StandardDrawer`, `V2FileUpload` (`shared/components/molecules/v2-file-upload`), `V2ExportExcelDrawer`, `V2ModulePage` (prop `actions`), `useV2PermissionChecker`, `useV2ToastStore`, `extractV2ApiError`, `cashflowManagementApi`, `useCashflowManagementMutations`, `useCashflowBranchOptionsQuery`.

## Spec
Phạm vi:
1. **Nhập tay** cả tab Sao kê NH và Sổ quỹ: nút "Tạo giao dịch" mở drawer; gọi `POST api/v2/cashflow-vouchers-management/manual`.
2. **Import sao kê**: nút "Import sao kê" ở cả hai tab (BIDV/TCB/Cash, tối đa 5 file, template mẫu cho tài khoản không tự đồng bộ), kết quả `count / updatedCount / skippedCount`, cho **rollback lô** ngay sau import (`DELETE batch/:id`).
3. **Xuất Excel**: tái dùng `BankStatementExportDrawer` + `core/export-jobs`, trỏ sang endpoint V2; API thêm hóa đơn link tra cứu vào các cột hóa đơn.

Ngoài phạm vi (đợt sau): hạch toán/bỏ hạch toán, tab Tổng quan (`dashboard-stats`), danh mục tài khoản/sổ quỹ + số dư đầu kỳ + file sao kê gốc, cấn trừ, truy vết, mở quyền ngoài admin, đổi URL chính, sửa 168 dòng +1 ngày và 4 dòng gắn vượt (dữ liệu cũ), xóa code V1.

| AC | Nội dung | Task |
| :-- | :-- | :-- |
| AC-1 | File xuất V2 có cả hóa đơn LINK (không cấn trừ) và NET_OFF; cột "Số tiền cấn trừ" trống với dòng LINK; 25 cột và tên file như V1 | 1.1.1, 1.1.2 |
| AC-2 | `date_to` dạng ngày trần của export gồm cả ngày cuối (giờ VN); khớp số dòng với list cùng bộ lọc | 1.2.1 |
| AC-3 | Web gọi endpoint V2 cho list, export (start/history/download/SSE); không còn gọi `bank-transactions-core` ở màn V2 mới | 2.1.1, 2.1.2, 4.2.1 |
| AC-4 | Drawer xuất Excel (Theo kỳ và Theo filter hiện tại) dùng ở V2, V1 không bị ảnh hưởng | 2.2.1, 2.2.2, 3.3.1 |
| AC-5 | Nhập tay tạo dòng BANK và CASH, validate (đúng một chiều, số tiền > 0, tài khoản/sổ quỹ bắt buộc, chi nhánh), bảng làm mới | 2.3.1, 3.1.1, 3.1.2 |
| AC-6 | Import tối đa 5 file, báo tạo/cập nhật/bỏ qua, rollback lô có xác nhận; lô đã gắn HĐ/phiếu garage hiện lỗi từ API | 2.3.2, 3.2.1, 3.2.2 |
| AC-7 | Nút theo quyền: nhập tay/import cần `CREATE` đúng nguồn (BANK_STATEMENTS/CASH_STATEMENTS), rollback cần `DELETE`; xuất cần `READ`; i18n vi/en; dùng được ở 390px | 3.3.2, 4.1.1 |
| AC-8 | Mirror V1 đúng: dòng tạo/import ở V2 hiện ở V1; số dòng cấn trừ và bút toán không đổi | 4.1.2 |

## Thiết kế

```mermaid
flowchart LR
  P["CashflowManagementListPage (V2ModulePage, actions)"] --> A1["Tạo giao dịch"] --> D1["ManualDrawer"] -->|POST manual| M["cashflow-vouchers-management"]
  P --> A2["Import sao kê"] --> D2["ImportDrawer (V2FileUpload)"] -->|POST import, DELETE batch| M
  P --> A3["Xuất Excel"] --> D3["BankStatementExportDrawer (tái dùng)"] -->|POST export/excel/background| X["export controller V2"]
  X --> J["export-jobs-bank-statements (SSE chung)"]
  M -->|mirror cùng transaction| V1["erp_bank_transactions"]
```

**API (chỉ mở rộng, không phá contract)**
- `cashflow-management-export.sql.ts`: thêm `EXPORT_LINKS_SQL` (hóa đơn từ `cashflow_invoice_links`, cùng cột với `EXPORT_NETOFF_SQL`, `netOffAmount = NULL`).
- `cashflow-management-export.service.ts#produce`: gộp NET_OFF ∪ LINK, loại trùng (hóa đơn có cả hai nguồn giữ một dòng NET_OFF); `NetOffInvoiceItem.netOffAmount` cho phép null, builder `legacy-statement-excel.ts`/V1 builder xử lý null thành ô trống (kiểm trong task 1.1.2, không đổi layout cột).
- Chuẩn hóa `date_to` ngày trần thành cuối ngày VN ngay trong `ExportCashflowManagementDto`/service xuất (không đổi hành vi list, trừ khi 1.2.1 chứng minh list cũng lệch thì báo anh quyết).

**Web**
- `v2/modules/bank-statements`: thêm tham số nguồn cho export (V1/V2): `createBankStatementExportApi(baseUrl)`; `buildExportPayload` có biến thể V2 (`date_from`, `date_to`, `sourceType`, `bankAccountId`/`cashBookId`, `transactionType`, `selected_columns`). V1 giữ nguyên mặc định, các test cũ phải PASS.
- `useBankStatementExportProgress`/store: dùng lại, SSE URL V2 `.../export/excel/progress/stream` (cùng processId).
- `v2/modules/cashflow-vouchers-management`: thêm `drawers/cashflow-manual-drawer/`, `drawers/cashflow-import-drawer/`, `components/molecules/cashflow-import-result/`, `api/` (create, import, rollback), mutations, locale `v2.cashflowManagement.manual|import|export.*`, hàm `buildBaseQuery` cho "Theo filter hiện tại" tái dùng `toCashflowManagementListParams`.
- Trang: truyền `actions` vào `V2ModulePage` theo tab đang xem và quyền; mỗi file ≤ 180 dòng.
- Không import chéo module: phần dùng chung (nếu cần) đặt ở `v2/core/cashflow-vouchers`.

## Rủi ro và cần anh lưu ý
- **Tái dùng drawer xuất**: drawer nằm trong module `bank-statements` nhưng được module `cashflow-vouchers-management` dùng. Nếu rule import chéo module chặn, chuyển phần dùng chung xuống `v2/core/export-jobs` hoặc `v2/core/cashflow-vouchers` (task 2.2.1 xử lý, ghi rõ nơi đặt).
- **"Theo filter hiện tại"** cần đọc state lọc của `V2StandardTable` (query hiện tại). Nếu `V2ModulePage` chưa phơi ra, task 3.3.1 đọc từ URL (`syncUrl`) bằng `useV2SearchParams`; không làm được thì dừng và hỏi anh trước khi cắt chế độ này.
- **Import ghi dữ liệu thật**: E2E chỉ chạy trên `erp_demo` với tài khoản `ai-test-*`, file mẫu nhỏ, rollback lô sau mỗi lần chạy. Không chạy trên production.
- 168 dòng +1 ngày và 4 dòng gắn vượt là lỗi dữ liệu cũ, đợt này **không** sửa.

## Task Breakdown

Tên Plane `[cashflow-vouchers] X.Y.Z`. File 1–2 mỗi task, spec cạnh file. Runner: Main Agent. `M` = `erp-api/src/v2/modules/cashflow-vouchers-management`, `W` = `erp-web/src/v2/modules/cashflow-vouchers-management`, `BS` = `erp-web/src/v2/modules/bank-statements`.

### Phase 1: API (Excel mở rộng; DB không đổi)
- [x] **1.1.1** Truy vấn link cho xuất · `[MODIFY] M/helpers/cashflow-management-export.sql.ts` · DoD: `EXPORT_LINKS_SQL` tham số hóa `$1 uuid[]`, cùng alias cột với `EXPORT_NETOFF_SQL`, bỏ link đã xóa mềm. Verify: `bunx tsc --noEmit`
- [x] **1.1.2** Gộp LINK vào `netOffDetails` · `[MODIFY] M/services/cashflow-management-export.service.ts` (+ `.spec.ts`), nếu cần `M/legacy/legacy-statement-excel.ts` · DoD: HĐ có cả hai nguồn chỉ một dòng NET_OFF; dòng LINK có `netOffAmount` trống; layout 25 cột không đổi; spec cover LINK-only, NET_OFF-only, cả hai. Verify: `bunx jest M/services/cashflow-management-export.service.spec.ts`
- [x] **1.2.1** `date_to` ngày trần gồm cả ngày cuối · `[MODIFY] M/services/cashflow-management-export.service.ts` hoặc DTO (+ spec) · DoD: `date_to=2026-12-10` lấy giao dịch 23:59 VN ngày 10; số dòng xuất = tổng list cùng bộ lọc. Verify: `bunx jest M/services/cashflow-management-export.service.spec.ts`
- [x] **1.3.1** Smoke export · `[MODIFY] erp-api/test/smoke/cashflow-vouchers-management.smoke.mjs` · DoD: thêm mục xuất (start → SSE/history → tải, mở file kiểm có hóa đơn LINK), chạy trên `erp_demo` cổng 10003. Verify: `node test/smoke/cashflow-vouchers-management.smoke.mjs` (sau `OK`)

Cổng: type:check, jest phạm vi chạm, commit + push, CI xanh rồi mới nối web.

### Phase 2: Web, client và export
- [x] **2.1.1** API client xuất dùng được cho V1 và V2 · `[MODIFY] BS/api/bankStatementExportApi.ts` (+ test), `BS/api/dtos/bankStatementExport.dto.ts` · DoD: `createBankStatementExportApi(baseUrl)`; export mặc định V1 giữ nguyên; thêm `cashflowManagementExportApi` trỏ `/api/v2/cashflow-vouchers-management/export/excel/background`. Verify: `bunx vitest run BS/api/bankStatementExportApi.test.ts`
- [x] **2.1.2** SSE tiến độ V2 · `[MODIFY] BS/hooks/useBankStatementExportProgress.ts` (+ test) · DoD: nhận URL progress theo nguồn; vẫn lọc theo processId `bank-statement-xlsx-export`. Verify: `bunx vitest run BS/hooks`
- [x] **2.2.1** Payload V2 + tham số hóa drawer · `[MODIFY] BS/drawers/BankStatementExportDrawer.helper.ts`, `BankStatementExportDrawer.hook.ts` (+ helper test) · DoD: biến thể `buildExportPayloadV2` (`date_from`, `date_to` ngày trần, không giờ); drawer nhận `exportApi` và `variant`; test V1 cũ PASS. Verify: `bunx vitest run BS/drawers/BankStatementExportDrawer.helper.test.ts`
- [x] **2.2.2** Export public qua barrel/lõi nếu cần · `[MODIFY] BS/index.ts` (hoặc chuyển phần dùng chung xuống core) · DoD: `W` import được drawer mà không deep import, đúng chiều import 4 tầng. Verify: `bunx tsc --noEmit` và `bash erp-web/.agents/scripts/audit-react-v2.sh` (nếu có)
- [x] **2.3.1** Client nhập tay · `[NEW] W/api/cashflowManualApi.ts` (hoặc mở rộng `cashflowManagementApi.ts`), `[MODIFY] W/api/dtos/cashflowManagement.dto.ts` · DoD: `CreateManualCashflowDto` khớp API (sourceType, bank/cash id, transactedAt, direction, amount, mô tả, đối tác, chi nhánh, phân loại, mục đích). Verify: `bunx tsc --noEmit`
- [x] **2.3.2** Client import + rollback · `[NEW] W/api/cashflowImportApi.ts` (+ test) · DoD: `multipart/form-data`, field `files`, `bankAccountId|cashBookId`, `branchId`; kiểu kết quả `count/updatedCount/skippedCount/importBatchId`; `rollbackBatch`. Verify: `bunx vitest run W/api/cashflowImportApi.test.ts`
- [x] **2.3.3** Mutation + invalidate · `[MODIFY] W/api/mutations/useCashflowManagementMutations.ts` (+ test) · DoD: `createManual`, `importStatement`, `rollbackBatch`; thành công thì làm mới list và column-options. Verify: `bunx vitest run W/api/mutations`

### Phase 3: Web, drawer và trang
- [x] **3.1.1** Form nhập tay · `[NEW] W/drawers/cashflow-manual-drawer/CashflowManualDrawer.form.tsx` + `.helper.ts` (+ test) · DoD: trường đổi theo tab (tài khoản NH hoặc sổ quỹ); một chiều IN/OUT, số tiền > 0; ngày giờ VN; đối tác (`useBusinessPartnerSelectOptionsQuery`), chi nhánh, phân loại/mục đích (rule ở `core/cashflow-vouchers`); không `blue-*`. Verify: `bunx vitest run W/drawers/cashflow-manual-drawer`
- [x] **3.1.2** Drawer nhập tay · `[NEW] W/drawers/cashflow-manual-drawer/CashflowManualDrawer.tsx`, `.hook.ts` · DoD: `V2StandardDrawer`, xác nhận khi đóng nếu chưa lưu, toast lỗi từ backend, mở bằng nút trang. Verify: `bunx vitest run W/drawers/cashflow-manual-drawer/CashflowManualDrawer.test.tsx`
- [x] **3.2.1** Drawer import · `[NEW] W/drawers/cashflow-import-drawer/CashflowImportDrawer.tsx`, `.hook.ts` (+ test) · DoD: chọn tài khoản/sổ quỹ, chi nhánh, `V2FileUpload` ≤ 5 file, `.csv/.xlsx/.xls`, tối đa 10MB/file; nút tải template mẫu cho tài khoản không phải BIDV/TCB (cột như V1). Verify: `bunx vitest run W/drawers/cashflow-import-drawer`
- [x] **3.2.2** Kết quả import và rollback · `[NEW] W/components/molecules/cashflow-import-result/CashflowImportResult.tsx` (+ test) · DoD: hiện tạo/cập nhật/bỏ qua; nút "Hoàn tác lô này" qua `V2ConfirmModal`; lỗi lô đã dùng (link HĐ, cấn trừ, phiếu garage) hiện thông điệp backend. Verify: `bunx vitest run W/components/molecules/cashflow-import-result`
- [x] **3.3.1** Xuất Excel trên trang · `[NEW] W/drawers/cashflow-export-drawer/CashflowExportDrawer.tsx`, `.hook.ts` · DoD: bọc `BankStatementExportDrawer` với `exportApi` V2; `buildBaseQuery` từ `toCashflowManagementListParams` và state lọc hiện tại; danh sách tài khoản/sổ quỹ từ query masters sẵn có. Verify: `bunx vitest run W/drawers/cashflow-export-drawer`
- [x] **3.3.2** Nút trên trang theo tab và quyền · `[MODIFY] W/pages/cashflow-management-list/CashflowManagementListPage.tsx`, `CashflowManagementListPage.hook.ts` (+ test) · DoD: `actions` của `V2ModulePage` có Tạo giao dịch, Import, Xuất Excel; ẩn theo quyền từng nguồn; mở/đóng drawer đồng bộ URL không làm hỏng `?open=`; locale vi/en thêm đủ. Verify: `bunx vitest run W/pages/cashflow-management-list`

### Phase 4: QC và đồng bộ tri thức
- [x] **4.1.1** Gate · `bun run type:check`, vitest phạm vi chạm, `bunx prettier --check`, `bunx eslint --max-warnings=0`, ngưỡng 180/250 dòng, kiểm i18n vi/en; Storybook story cho hai drawer mới
- [x] **4.1.2** E2E · `[MODIFY] erp-web/e2e/cashflow-management-v2.e2e.mjs` (desktop + 390×844, `ai-test-*`, `erp_demo`): tạo tay BANK và CASH → thấy trong bảng và V1; import file mẫu → báo đếm → rollback; xuất Excel Theo kỳ và Theo filter → tải file, kiểm hóa đơn link; số dòng cấn trừ và bút toán không đổi
- [x] **4.2.1** Quét web V2 không gọi `bank-transactions-core` cho ba luồng mới (`grep` có kiểm chứng)
- [x] **4.2.2** Module skill (`erp-api` + `erp-web` `cashflow-vouchers-management`), `/sync-agents`, `walkthrough.md`, lưu plan tại `.agents/plans/cashflow-management-write-v2/`
- [ ] **4.2.3** Final Gate: commit từng repo (API trước, rồi web), `git pull --rebase github-industries erp-master`, push, CI xanh (chỉ push khi anh đồng ý)

## Verification tổng
1. Jest `M` (export, import, command) + `bun run type:check` ở erp-api.
2. Vitest phạm vi chạm ở erp-web + `type:check`, eslint, prettier.
3. Smoke API 1.3.1 và E2E 4.1.2 trên `erp_demo`.
4. CI GitHub xanh trên commit cuối của cả hai repo.

## Rollback
Mỗi phase một commit. API chỉ mở rộng nội dung file xuất (không đổi schema, không đổi route). Web: nút mới nằm sau quyền và route V2 chỉ admin; lùi bằng revert commit. Dữ liệu import thử rollback bằng `DELETE batch/:id`.

## Open Questions (giả định đã chọn)
- Template import mẫu giữ cột như V1 (Ngày, Giờ, Số tiền, Loại IN/OUT, Diễn giải, Số dư, Tên đối ứng, Số tham chiếu). Nếu parser V2 khác V1 ở đâu, task 3.2.1 kiểm `legacy-statement-parsers.ts` rồi chỉnh template.
- Chi nhánh gán khi import/nhập tay: lấy chi nhánh của tài khoản nếu có, không thì chi nhánh đang chọn (như V1).

## Session Checkpoint
- Active Task: 4.2.3 Final Gate (commit từng repo, pull --rebase, push, CI xanh) chờ anh đồng ý. 4.1.1, 4.1.2, 4.2.1 đã Done; 4.2.2 đang hoàn tất (module skill, walkthrough, sync-agents).
- Plane: Story KINDU-4283, Task KINDU-4284..4305, Cycle `Phase: Cashflow Management Write V2 (2028-06-19)`.
- Đã verify: xem walkthrough.md của repo. Chưa commit, chưa push.
