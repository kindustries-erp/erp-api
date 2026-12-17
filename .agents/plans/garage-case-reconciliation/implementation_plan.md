# Đối chiếu phiếu dịch vụ garage V2 bằng file Excel: Kế Hoạch Triển Khai (erp-api + erp-web)

Kế toán tải file các phiếu dịch vụ (PDV) kèm phiếu thu chi đang có, điền những khoản thu chi thực tế (thu của ai, bao nhiêu, nguồn nào, cho việc gì; chi tương tự), rồi upload. Hệ thống lưu file, mở drawer đối soát so sánh hệ thống với file, đánh dấu chỗ lệch và xung đột, và tạo phiếu thu chi cho các dòng còn thiếu khi kế toán bấm áp dụng.

Track: T1 (tính năng mới, dựa trên khung đối chiếu của dòng tiền V2)
Structure: /erp-api-structure (Phần B, thư mục con `reconciliation/` trong `cashflow-garage`) và /erp-ui-structure (Phần B, `core/reconciliation` + `core/cases-garage`)
Consistency Check: đạt (bảng truy vết ở mục Spec)
Plane: chờ `OK`, rồi tạo Module `garage-case-reconciliation`, Story, Task trước khi sửa file.
RequestFeedback: true

## 🔎 Tiền lệ trên Plane
| Item | State | Giống/khác |
| :-- | :-- | :-- |
| KINDU-4343 `[netoff-flow] 1.` cấn trừ V2 + đối chiếu Excel (4351 core file, 4353 web core) | Done | Cùng khung export → preview → apply → lịch sử → hoàn tác. Khác: chỉ sửa cấn trừ và nhãn, không tạo phiếu. |
| KINDU-4476 `[cashflow-vouchers] 1.` file đối chiếu lớn, footer | Done | Kinh nghiệm trần dòng, chunk, nút ở footer drawer. |
| Không có item đối chiếu cho PDV garage | — | Quyết định đề xuất: tạo Story mới, liên kết KINDU-4343. |

## 📝 Spec
- **Mục tiêu**: kế toán đối chiếu thu chi của PDV V2 bằng file Excel; hệ thống chỉ ra chỗ lệch và tự tạo phiếu thu chi còn thiếu, có lịch sử file và hoàn tác.
- **Phạm vi**:
  - Export theo kỳ (ngày phát sinh PDV) + chi nhánh, hoặc theo các PDV đang chọn; mở từ bảng PDV ("Thao tác" → "Đối chiếu thu chi") và từ drawer một PDV.
  - File: mỗi phiếu thu chi đang có một dòng (khóa); dòng trống dưới mỗi PDV để điền khoản mới.
  - Preview: lưu file + lô, so sánh 3 phía (lúc tải, trong file, hệ thống hiện tại), xung đột khi hệ thống đổi sau lúc tải.
  - Apply: tạo phiếu thu/chi mới (qua đúng luồng `recordVoucher`, phân bổ công nợ), gắn dòng tiền (sao kê/sổ quỹ) nếu file ghi mã dòng tiền.
  - Lịch sử lô, tải lại file, hoàn tác (hủy các phiếu đã tạo nếu chưa bị sửa).
- **Ngoài phạm vi** (đợt sau): sửa hoặc hủy phiếu đã có từ file (chỉ báo lệch); phiếu LEGACY không bao giờ sửa qua file; đối chiếu chi phí vận hành; V1.
- **Tiêu chí chấp nhận**
  - `AC-1`: bảng `reconciliation_batches_garage` có migration + `down()`; file export/upload lưu qua `file_attachments` (owner `GARAGE_CASE_RECONCILIATION`), tải lại được.
  - `AC-2`: export ra xlsx có sheet `Đối chiếu`, dropdown (Thu/Chi, bên trả KH/BH, phương thức, nội dung theo loại, trạng thái), cột khóa bị sửa thì dòng bị từ chối; mã lô ẩn trong file.
  - `AC-3`: preview trả danh sách thay đổi `VOUCHER_CREATE` (dòng mới), `VOUCHER_MISMATCH` (phiếu có sẵn nhưng file ghi khác, chỉ thông tin), `VOUCHER_MISSING` (hệ thống có, file xóa dòng, chỉ thông tin), cờ `conflict`, và lỗi theo dòng (thiếu số tiền, nội dung sai loại, PDV đã hủy, quy tắc R của `assertGarageVoucherRules`, hoa hồng 6.x không có trong PDV, mã dòng tiền sai chiều hoặc vượt số tiền).
  - `AC-4`: apply chỉ các `VOUCHER_CREATE` được chọn, trong MỘT transaction, khóa lô `pessimistic_write`, chạy lại không tạo trùng (khóa idempotency theo lô + dòng); công nợ PDV giảm đúng như tạo phiếu tay; phiếu nguồn `RECONCILIATION`.
  - `AC-5`: hoàn tác hủy phiếu đã tạo bằng luồng hủy chuẩn, bỏ qua phiếu đã bị sửa sau áp dụng (báo `skipped`), có dry-run.
  - `AC-6`: quyền: export `GARAGE_CASHFLOW:READ`, preview/apply/hoàn tác `GARAGE_CASHFLOW:CREATE` (+`DELETE` cho hoàn tác); PDV ngoài chi nhánh người dùng bị chặn; audit export/apply/revert.
  - `AC-7`: web: drawer đối chiếu dùng `core/reconciliation` (bước file theo kỳ, preview, lịch sử), nút "Áp dụng N" ở footer, conflict bỏ chọn mặc định, modal xác nhận; i18n VI/EN.
  - `AC-8`: smoke API và E2E web trên `erp_demo`: export → điền 1 thu + 1 chi → preview → apply → công nợ đổi đúng → hoàn tác → công nợ trở lại.

| AC | Task | Verification |
| :-- | :-- | :-- |
| AC-1 | 1.1.1, 1.1.2, 2.1.1, 2.4.1 | jest migration + file service; bảng trống trên demo |
| AC-2 | 2.2.1, 2.2.2 | jest workbook/parse |
| AC-3 | 2.3.1, 2.3.2 | jest diff + preview service |
| AC-4 | 2.1.2, 2.4.2 | integration spec apply |
| AC-5 | 2.4.3 | integration spec revert |
| AC-6 | 2.5.1 | jest controller/facade guard |
| AC-7 | 3.1.1–3.3.1 | vitest core/reconciliation, drawer |
| AC-8 | 4.1.1, 4.1.2 | smoke + E2E trên demo |

## ⚠️ User Review Required
> - Dòng tiền V2 hiện KHÔNG tạo phiếu khi đối chiếu; đây là loại thay đổi mới (`VOUCHER_CREATE`). Phiếu có sẵn mà file ghi khác chỉ được báo, không sửa (tránh đếm trùng công nợ phiếu LEGACY).
> - Lô đối chiếu garage dùng bảng riêng `reconciliation_batches_garage` (không chung `finance_reconciliation_batches` vì `source_type` ở đó gắn với BANK/CASH và quyền dòng tiền).
> - Web core `core/reconciliation` được mở rộng: loại thay đổi mới và bước chọn file theo kỳ (không bắt buộc chọn tài khoản). Dòng tiền V2 giữ nguyên hành vi.

## ❓ Open Questions (giả định đã chọn nếu anh không đổi)
- [x] `[ĐÃ CHỐT 2026-12-17]` Phạm vi một file: theo kỳ + chi nhánh (nhiều PDV), và có thể mở cho một PDV từ drawer. Giả định: cả hai, trần 2.000 PDV / 5.000 dòng.
- [x] `[ĐÃ CHỐT 2026-12-17]` Trạng thái phiếu tạo từ file: cột "Trạng thái" (Đã thu/Đã chi, Dự thu, Chờ chi), mặc định Đã thu cho thu và Chờ chi cho chi (giống tạo tay). Giả định: như vậy.
- [x] `[ĐÃ CHỐT 2026-12-17]` "Nguồn": cột Phương thức (Tiền mặt, Chuyển khoản…) bắt buộc; cột "Mã dòng tiền" (sao kê/sổ quỹ V2) tùy chọn, có thì gắn luôn. Giả định: như vậy.
- [x] `[ĐÃ CHỐT 2026-12-17]` Phiếu có sẵn mà file ghi khác (số tiền, ngày, nội dung) hay bị xóa khỏi file: chỉ hiện để xem, không áp dụng. Giả định: như vậy; sửa/hủy từ file làm đợt sau nếu anh cần.

## 🏛️ Thiết kế kỹ thuật

```mermaid
flowchart LR
  U[Kế toán] -->|Thao tác → Đối chiếu thu chi| X[POST export]
  X --> B1[(lô EXPORT + snapshot)] --> F1[xlsx: PDV + phiếu có sẵn + dòng trống]
  U -->|điền, upload| P[POST preview]
  P --> PR[parse + đọc dòng theo mã PDV/mã phiếu] --> D[diff 3 phía + kiểm quy tắc] --> B2[(lô UPLOAD PREVIEWED + file)]
  B2 --> DR[Drawer: lỗi theo dòng, bảng thay đổi, conflict]
  DR -->|Áp dụng N| A[POST :id/apply]
  A --> TX[1 transaction: recordVoucherWithin từng dòng, gắn dòng tiền, phân bổ công nợ] --> B3[(lô APPLIED, changes.voucherId)]
  DR -->|Hoàn tác| R[POST :id/revert → hủy phiếu chưa bị sửa]
```

### Dữ liệu
- `reconciliation_batches_garage`: `id`, `kind` (EXPORT/UPLOAD/REVERT), `status` (EXPORTED/PREVIEWED/APPLIED/REVERTED), `parent_id`, `branch_id` (nullable), `date_from`, `date_to`, `case_ids` jsonb (khi chọn PDV), `file_name`, `file_attachment_id`, `snapshot` jsonb, `changes` jsonb, `actor_id`, `applied_at`, `extra_data`, timestamps; index (`created_at`), (`parent_id`).
- `cashflow_vouchers_garage.source`: thêm giá trị `RECONCILIATION` (cột varchar, không cần migration nếu không có CHECK; kiểm ở 1.1.1) và `extra_data.reconBatchId`.

### File Excel (sheet `Đối chiếu`)
- Khóa (xám): Mã PDV, Biển số, Khách hàng, Ngày phát sinh, Tổng tiền, Phải thu KH, Phải thu BH, Đã thu, Còn phải thu, Mã phiếu thu chi, Khóa dòng (ẩn).
- Điền: Loại (Thu/Chi), Ngày, Bên trả (KH/BH, cho thu), Đối tượng (cho chi), Số tiền, Phương thức, Mã dòng tiền (tùy chọn), Nội dung (dropdown theo loại, danh mục `cashflow-catalog.ts`), Trạng thái, Ghi chú.
- Sheet ẩn `_ma_lo` (mã lô), `DanhMuc` (named range). Mỗi PDV: các dòng phiếu có sẵn + 2 dòng trống; thêm 300 dòng trống cuối (điền Mã PDV tay).

### API (`api/v2/cashflow-garage/reconciliation`)
`POST export` · `POST preview` (multipart `file`) · `GET history` · `GET :batchId` · `GET :batchId/file` · `POST :batchId/apply` `{changeIds[]}` · `POST :batchId/revert` `{dryRun?}`. Guard `JwtAuthGuard` + `CoreRbacGuard`, `@AuditLog` cho export/apply/revert.

### Tái dùng
- `reconciliation-file-core`: thêm vào contract kiểu tạo thực thể (`ReconCreateRow`) và hàm thuần `diffEntityRows` (không đổi `diffReconciliation` hiện có).
- `GarageDebtsFlowService`: tách thân `recordVoucher` thành `recordVoucherWithin(manager, …)`; `recordVoucher` cũ gọi lại (giữ hành vi, spec hiện có phải pass). `GarageVoucherManagementLinkService.linkWithin` tương tự.
- Đọc phiếu theo PDV: `loadCaseVoucherShares` (gồm phiếu chia nhiều PDV).
- Lưu file: `FileAttachmentCommandService.upload` + policy owner mới (mẫu `reconciliation-file-owner.policy.ts`).
- Web: `ReconciliationPort` + `useReconciliationPanel`; mở rộng `ReconciliationChangeKind` và `ReconciliationFileStep` (chế độ kỳ không tài khoản).

### Bảo mật và đồng thời
- Không tin id trong file: map Mã PDV/Mã phiếu qua snapshot và DB; PDV khác chi nhánh, đã xóa, đã hủy → lỗi dòng.
- Giới hạn file 10 MB, 5.000 dòng; DTO class cho mọi body; không lộ lỗi nội bộ.
- Apply: khóa lô, đọc lại trạng thái hiện tại; PDV đổi phiếu sau lúc preview → 409 "upload lại".

### Rollback
- Code: revert commit; migration `down()` xóa bảng mới.
- Dữ liệu: hoàn tác từng lô (hủy phiếu đã tạo theo luồng hủy chuẩn, công nợ trở lại).

## 📋 Task Breakdown 3 Cấp & DoD

### Phase 1: DB
- [x] **1.1.1** Gate 0: `SELECT current_database()`, đọc cột `cashflow_vouchers_garage` (`source` có CHECK không), `file_attachments.owner_type`; chốt tên bảng, cột. Verification: truy vấn `information_schema` (chỉ đọc).
- [x] **1.1.2** [NEW] migration `CreateReconciliationBatchesGarage` (+spec, `down()`); chạy trên `erp_demo` (báo tên DB). Verification: `bunx jest src/migrations/<tên>.spec.ts`; `bun run migration:run`.

### Phase 2: API (`cashflow-garage/reconciliation/`)
- **2.1 Nền**
  - [x] **2.1.1** [NEW] entity lô + đăng ký module/`data-source.ts`; owner type `GARAGE_CASE_RECONCILIATION` + policy file (+spec). Verification: `bunx jest src/v2/modules/cashflow-garage/reconciliation`, `bunx tsc --noEmit`.
  - [x] **2.1.2** [MODIFY] `garage-debts-flow.service.ts`: tách `recordVoucherWithin`; `garage-voucher-management-link.service.ts`: `linkWithin`. Verification: `bunx jest src/v2/modules/cashflow-garage/services`.
- **2.2 File**
  - [x] **2.2.1** [NEW] snapshot (PDV + phiếu theo `loadCaseVoucherShares`) + cột + workbook builder (dropdown, khóa, `_ma_lo`). Verification: jest `reconciliation-workbook`.
  - [x] **2.2.2** [NEW] parse + đọc dòng (map theo tiêu đề, dòng sửa ô khóa bị từ chối, map nhãn → mã). Verification: jest `reconciliation-parse`, `-rows`.
- **2.3 So sánh**
  - [x] **2.3.1** [MODIFY] `reconciliation-file-core`: `ReconCreateRow`, `diffEntityRows` (+spec). Verification: `bunx jest src/v2/core/reconciliation-file-core`.
  - [x] **2.3.2** [NEW] dịch thay đổi garage (CREATE/MISMATCH/MISSING), kiểm quy tắc (`assertGarageVoucherRules`, guard hoa hồng, PDV hủy, mã dòng tiền). Verification: jest `reconciliation-changes`.
- **2.4 Dịch vụ**
  - [x] **2.4.1** [NEW] export + preview service (lưu lô, file). Verification: jest service spec.
  - [x] **2.4.2** [NEW] apply service (transaction, khóa lô, idempotency, `recordVoucherWithin`, `linkWithin`) + integration spec. Verification: `bunx jest reconciliation-apply.integration`.
  - [x] **2.4.3** [NEW] revert + history/detail/file. Verification: jest `reconciliation-revert`, `-query`.
- **2.5 Cổng**
  - [x] **2.5.1** [NEW] controller + facade (quyền, chi nhánh, audit) + DTO. Verification: jest controller/facade; `bunx tsc --noEmit`.

### Phase 3: Web
- [x] **3.1.1** [MODIFY] `core/reconciliation`: kiểu thay đổi mới, chế độ bước file theo kỳ, cột preview cho phiếu (+test, stories). Verification: `bunx vitest --run src/v2/core/reconciliation`.
- [x] **3.2.1** [NEW] API client + port garage (`useGarageCaseReconciliationPort`) trong `modules/cases-garage`. Verification: vitest port.
- [x] **3.2.2** [NEW] drawer `GarageCaseReconciliationDrawer` (footer "Áp dụng N", i18n VI/EN) + nút ở "Thao tác" bảng PDV và drawer PDV. Verification: vitest drawer, row-actions.
- [x] **3.3.1** Skill web `cases-garage`, `cashflow-vouchers-management` (core/reconciliation). Verification: `/sync-agents --check`.

### Phase 4: QC
- [x] **4.1.1** [NEW] smoke `test/smoke/garage-case-reconciliation.smoke.mjs` (ghi DB, chỉ DB test) + skill `erp-e2e-api-smoke`. Verification: chạy trên API local `erp_demo`.
- [x] **4.1.2** [NEW] E2E `e2e/garage-case-reconciliation.e2e.mjs` + skill `erp-e2e-playwright`. Verification: chạy trên web 5173.
- [x] **4.2.1** Skill API `cashflow-garage`/`garage-cashflow`, commit, pull --rebase, push `erp-master` hai repo, CI xanh. Staging/production chỉ khi anh yêu cầu.
- [x] **4.3.1** (KINDU-5018, anh chốt 2026-12-17) Bỏ lọc chi nhánh khỏi đối chiếu PDV: API không đọc `x-erp-branch-id`, web không gửi; phiếu lấy chi nhánh của PDV. Verification: jest 614 pass, vitest 300 pass, smoke ALL PASS, E2E 8/8 (shell khác chi nhánh PDV) trên `erp_demo`.

## ⏸️ Session Checkpoint
- **Active Task**: hoàn tất (4.3.1 push). Smoke 13/13, E2E 8/8 PASS trên `erp_demo` ngày 2026-12-17.
- **Tiến độ**: Phase 1 + 2 xong (Plane KINDU-4996..5007 Done). Migration đã chạy trên `erp_demo`. API: `src/v2/modules/cashflow-garage/reconciliation/` (module riêng, đăng ký `app.module`), core thêm `diffEntityRows`; `GarageDebtsFlowService` tách `recordVoucherWithin`/`changeVoucherStatusWithin`/`runFlowTransaction`, link service tách `linkWithin`. jest reconciliation 36/36, cashflow-garage + core pass, tsc + eslint sạch. Chưa commit.
- **Hợp đồng API cho Web**: `POST export {dateFrom,dateTo}|{caseIds}` → xlsx; `POST preview` multipart `file` → `{batchId, changes[], errors[]}` (change: `id, kind CREATE|MISMATCH|MISSING, groupId, caseCode, voucherCode, field, before, after, current, conflict, rowNumber, draft`); `POST :id/apply {changeIds}` chỉ CREATE; `POST :id/revert {dryRun}` → `{revertable, skipped}`; `GET history?caseId&page&limit`; `GET :id`; `GET :id/file`.
- **Hành động tiếp theo khi Resume**: 3.1.1 → 3.2.1 → 3.2.2 → 3.3.1 → 4.x.
