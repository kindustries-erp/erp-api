# Unified Cashflow V2 API: Kế Hoạch Triển Khai (erp-api)

Gom thu chi về một lõi `cashflow-vouchers-core` (có `branch_ids`, `partner_id`) để mọi module thu chi kế thừa; dựng `cashflow-vouchers-management` (sao kê NH + sổ quỹ, đủ tính năng Cashflow V1); link dòng tiền ↔ hóa đơn chỉ ở mức liên kết, không cấn trừ; link phiếu garage ↔ dòng tiền đặt trong `debts-flow-garage`.

Track: T2 (V2 chạy song song V1, V1 bank-transactions giữ nguyên hành vi)
Structure: /erp-api-structure (Phần B: module v2 + orchestrator)
Repo / branch: `erp/erp-api` · `erp-master` (sạch, HEAD `4df44fa8`)
Consistency Check: đạt (AC-1..AC-11 đều có task và lệnh verify; task 1–2 file)
Plane: KINDU-4040..4044 (Story) + KINDU-4045..4082 (Task), module `cashflow-vouchers`, cycle Cashflow P1/P2/P3/P5

---

## Context

Plan tham khảo (Antigravity, `6980719f…/implementation_plan.md`) đúng hướng nhưng có mấy chỗ cần sửa trước khi làm. Anh đã chốt: chia 4 mốc trong 1 plan; link garage ↔ dòng tiền đặt ở `debts-flow-garage`.

### Thay đổi so với plan tham khảo

| # | Plan tham khảo | Plan này | Lý do |
| :--- | :--- | :--- | :--- |
| 1 | Gate 0 trên `erp_demo` (repos-dev-01) | Lúc lập plan `.env` dev-03 trỏ production; **anh đã đổi `.env` sang `erp_demo` (2026-12-10)** | Chạy migration/backfill/smoke trên `erp_demo` (kiểm `current_database()` trước khi ghi). Production đi qua CI + runbook `db-migrate`, không chạy tay. |
| 2 | Một đợt lớn, nhiều task chạm 4–6 file | 4 mốc M1–M4, mỗi mốc commit + CI xanh mới qua mốc sau; task 1–2 file | V1 có ~9.300 dòng, 38 endpoint; chia mốc để rollback từng phần |
| 3 | Orchestrator mới tự khóa và ghi `cashflow_vouchers_garage` + mirror `kgara_*` | Link garage ↔ dòng tiền là lệnh mới trong `debts-flow-garage` (route `api/v2/cashflow-vouchers-garage/:id/management-link`) | `debts-flow-garage` đã giữ mọi lệnh ghi phiếu garage, `LegacyKgaraMirrorService`, settlement. Không nhân đôi logic khóa/mirror |
| 4 | Backfill `erp_invoice_voucher_netoff` → `cashflow_invoice_links` | Không backfill. `linkedInvoices` = link-only (`cashflow_invoice_links`) ∪ cấn trừ V1 (`erp_invoice_voucher_netoff`, `kind: NET_OFF`, chỉ đọc) | Garage vẫn tạo netoff mới hằng ngày; backfill một lần sẽ lệch ngay. Đọc union luôn đúng |
| 5 | `voucher_code` backfill = `BNK-yyyymmdd-<8 hex của UUID>` | `BNK-/CSH-yyyymmdd-NNNN` theo `ROW_NUMBER()` trong ngày + nguồn (sắp theo `trans_date, stt, id`), cùng quy tắc với `ManagementVoucherCodeService` | Mã đọc được, liên tục, không phụ thuộc UUID, không đụng unique index |
| 6 | Orchestrator `cashflow-link-flow-core` + module `cashflow-links-flow` | `cashflow-links-flow-core` + `cashflow-links-flow-finance` | Đúng quy ước `<họ>-flow-core` / `<họ>-flow-<biến thể>` (như `procurement-flow-garage`, `debts-flow-garage`). Route `api/v2/cashflow-links-flow-finance` |
| 7 | Chặn HĐ trạng thái 4/6 viết mới | Dùng lại `NETOFF_BLOCKED_TAX_STATUSES` / `TAX_INVOICE_STATUS` ở `src/erp-invoices-core/helpers/invoice-tax-status.helper.ts` (commit KINDU-4037) | Reuse-first |
| 8 | Lõi command đặt mặc định `payerType: 'KH'` | Đưa mặc định garage xuống hook `protected defaults()` của module con | Lõi đa ngành không biết `payerType` |
| 9 | Mọi chỗ V2 còn đọc/ghi V1 rải rác | Gom vào `cashflow-vouchers-management/legacy/` (mirror V2→V1, projector V1→V2, đọc parser V1) | Theo chốt "V2 độc lập, gom ranh giới V1 để gỡ sau" |
| 10 | Link đường dẫn `file:///home/dev/repos-dev-01/...` | Đường dẫn tương đối trong `erp/erp-api` | Không hard-code workspace |

---

## 🔎 Tiền lệ trên Plane (theo plan tham khảo, sẽ quét lại sau `OK`)

- `KINDU-3600..3629` `[garage-cashflow-v2]` · Done · liên quan trực tiếp (lõi + garage V2).
- `KINDU-3516`, `KINDU-3522` · Done · script gắn phiếu thu garage với sao kê → nay thành API ở M4.
- `KINDU-4037` · Done · chặn cấn trừ HĐ 4/6, dùng lại helper.
- Quyết định đề xuất: tạo Story mới `[cashflow-vouchers]`, ghi liên kết các tiền lệ trên.

## 🧭 Gate 0 DB (read-only, chạy lại trên `erp_demo` ngày 2026-12-10)

- `current_database()` = `erp_demo`. `cashflow_vouchers_garage` 849 dòng: 104 dòng có `erp_bank_transaction_id` (cả 104 tồn tại trong `erp_bank_transactions`), 0 dòng có `erp_cash_voucher_id`, 88 dòng `branch_id` null. `erp_bank_transactions` BANK 2.006 + CASH 178 (1 xóa mềm); 0 dòng debit và credit cùng bằng 0, 0 dòng cả hai > 0. `erp_invoice_voucher_netoff` 1.970 dòng.
- Chưa có `cashflow_vouchers_management`, `cashflow_invoice_links`; garage thiếu `branch_ids`, `partner_id`, `cashflow_management_id`.
- **Chưa đọc được production** (bị chặn quyền). Task 1.2.4 đo lại trên DB test mới nhất; số production đo ở bước deploy theo runbook.
- `erp_bank_transactions.trans_date` là `timestamp` (không tz): backfill `trans_date::date` theo giờ đã lưu, kiểm bằng mẫu 20 dòng trước khi chốt công thức múi giờ.

---

## 📝 Spec

- **Mục tiêu**: lõi thu chi đa ngành; module dòng tiền V2 đủ tính năng V1; link dòng tiền ↔ HĐ không cấn trừ; link phiếu garage ↔ dòng tiền.
- **Trong phạm vi**: `src/v2/core/cashflow-vouchers-core`, `src/v2/modules/cashflow-vouchers-garage`, `debts-flow-garage` (thêm lệnh link), `src/v2/modules/cashflow-vouchers-management` (mới), `src/v2/core/cashflow-links-flow-core` + `src/v2/modules/cashflow-links-flow-finance` (mới), 3 migration, hook projector trong `src/bank-transactions-core`, `DocumentTraceabilityService`.
- **Ngoài phạm vi**: không ghi `erp_invoice_voucher_netoff`, không trừ công nợ HĐ, không tự sinh bút toán khi link; không đổi hành vi endpoint V1 `bank-transactions-core`; UI `erp-web` làm ở plan sau; không chạy migration production tay.

| AC | Mô tả | Task | Verification |
| :--- | :--- | :--- | :--- |
| AC-1 | `BaseCashflowVoucherEntity` có `branchId`, `branchIds`, `partnerId`, không còn cột garage; lõi pass layout test | 1.1.1, 1.1.2 | `bun test plop-helpers/apiCoreLayout.test.mjs` |
| AC-2 | Lõi command chuẩn hóa cặp `branchId/branchIds`, hook `defaults()`; helper lọc đa chi nhánh dùng chung | 1.1.3, 1.1.4 | `bunx jest src/v2/core/cashflow-vouchers-core` |
| AC-3 | Garage giữ 100% cột/hành vi; spec garage + debts-flow-garage pass | 1.1.5, 1.1.6 | `bunx jest src/v2/modules/cashflow-vouchers-garage src/v2/modules/debts-flow-garage` |
| AC-4 | 3 migration có `up()/down()`; `cashflow_vouchers_management` backfill 1:1 UUID, số dòng và tổng tiền khớp `erp_bank_transactions` | 1.2.1–1.2.4 | migration spec + SQL đối soát trên `erp_demo` |
| AC-5 | API đọc: list `{items, pagination, summaries}`, column-options, GMT+7, đa từ khóa, `__BLANK__`, `branchIds`, `sourceType`, `transactionType`; detail có `linkedInvoices` (link ∪ netoff) và `linkedGarageVouchers` | 2.1.1–2.2.2 | `bunx jest src/v2/modules/cashflow-vouchers-management/services/cashflow-management-query.service.spec.ts` |
| AC-6 | Dashboard-stats, partner-stats, masters đọc | 2.2.3, 2.3.1 | spec analytics + controller |
| AC-7 | Mirror V2→V1 cùng transaction, cùng UUID; projector V1→V2 sau commit, idempotent | 2.4.1–2.4.3 | spec `legacy/` |
| AC-8 | Tạo tay, cập nhật (khóa `description` gốc), import BIDV/TCB/Cash có khử trùng + rollback lô, CRUD masters | 2.4.4–2.4.7 | spec từng service |
| AC-9 | Posting `getPosting/post/unpost` chia theo `branchIds`; xuất Excel nền 25 cột qua `export-jobs-bank-statements` | 2.4.8, 2.4.9 | spec posting + export |
| AC-10 | Link/bulk/unlink + gợi ý dòng tiền ↔ HĐ: chỉ ghi `cashflow_invoice_links`, 0 ghi netoff, 0 bút toán; chặn HĐ 4/6 | 2.6.1–2.6.5 | `bunx jest src/v2/modules/cashflow-links-flow-finance` (có integration spec) |
| AC-11 | Link/unlink phiếu garage ↔ dòng tiền (BANK/CASH) trong `debts-flow-garage`: khóa phiếu, cùng chiều thu/chi, cập nhật `cashflow_management_id` + cột V1 tương ứng + mirror kgara; traceability hiển thị cạnh mới | 2.7.1–2.7.3 | spec link service + traceability |
| AC-12 | Ngưỡng 300/500/800, Clean DI, 0 entity leak, smoke API xanh, module skill cập nhật | 3.1.1–3.2.2 | scanner `--strict`, smoke, `validate-agent-system.sh` |

---

## ⚠️ User Review Required

1. **Bảng mới `cashflow_vouchers_management` + mirror 2 chiều có ranh giới**: V2 là nơi ghi chính; mọi lệnh ghi V2 mirror sang `erp_bank_transactions` trong cùng transaction (34 file V1 còn đọc bảng này: công nợ HĐ, dashboard, kgara…). V1 còn ghi (trang V1, import V1, script garage) thì projector chiếu sang V2 sau commit. Toàn bộ nằm trong thư mục `legacy/` để gỡ khi tắt V1.
2. **`linkedInvoices` đọc union** link-only + netoff V1; không backfill.
3. **Garage**: dời cột riêng từ class cha xuống `CashflowVoucherGarage` chỉ ở TypeScript, tên cột DB giữ nguyên; thêm 3 cột mới vào bảng garage.
4. **DB**: `.env` dev-03 (cả `DATABASE_URL` và `DATABASE_URL_TEST`) trỏ `erp_demo` từ 2026-12-10. Migration/smoke chạy trên `erp_demo`, kiểm `current_database()` và báo anh trước khi ghi.

## ❓ Open Questions (giả định nếu anh bỏ qua)

- [ ] Chiều link dòng tiền ↔ HĐ: giả định **linh hoạt cả 2 chiều**, chỉ chặn HĐ trạng thái 4/6.
- [ ] Projector V1→V2: giả định **Có** (hook sau commit ở các lệnh ghi V1).
- [ ] Commit/push: giả định **mỗi mốc commit + push `erp-master` khi anh đồng ý**, chờ CI xanh rồi qua mốc sau.

---

## 🏛️ Thiết kế kỹ thuật

```mermaid
flowchart LR
  subgraph Core["src/v2/core"]
    CVC["cashflow-vouchers-core<br/>BaseCashflowVoucherEntity (+branchIds, partnerId)<br/>AbstractCommand / AbstractQuery / branch-scope helper"]
    CLFC["cashflow-links-flow-core<br/>ports + AbstractCashflowLinksFlowService"]
  end
  subgraph Mods["src/v2/modules"]
    CVM["cashflow-vouchers-management<br/>query · command · import · posting · analytics · masters<br/>legacy/: mirror V2→V1, projector V1→V2"]
    CVG["cashflow-vouchers-garage"]
    DFG["debts-flow-garage<br/>+ management-link"]
    CLF["cashflow-links-flow-finance"]
    INV["invoices-finance / erp_invoices"]
  end
  V1[("erp_bank_transactions (V1)")]
  CVC --> CVM & CVG
  CLFC --> CLF
  CLF -- "cashflow_invoice_links (link-only)" --> CVM
  CLF -- "InvoiceLinkTargetPort" --> INV
  DFG -- "cashflow_management_id" --> CVG
  DFG -. "đọc dòng tiền (khóa)" .-> CVM
  CVM <-. "legacy/ mirror + projector" .-> V1
```

### DB contract

- **Migration A** `<ts>-upgrade-cashflow-vouchers-garage-branch-ids.ts`: thêm `branch_ids uuid[] NOT NULL DEFAULT '{}'`, `partner_id uuid`, `cashflow_management_id uuid`; backfill `branch_ids = ARRAY[branch_id]`; GIN `branch_ids`, B-tree `cashflow_management_id`. `down()` gỡ index + 3 cột.
- **Migration B** `<ts>-create-cashflow-vouchers-management.ts`: bảng `cashflow_vouchers_management` = cột lõi + cột NH/quỹ (`source_type`, `bank_account_id`, `cash_book_id`, `stt`, `seq_no`, `transacted_at`, `efd_date`, `reference_number`, `debit_amount`, `credit_amount`, `balance` `numeric(18,4)`, `description`, `correspondent_*`, `category_id`, `cashflow_classification`, `cashflow_purpose`, `import_batch_id`). Backfill 1:1 cùng `id`; `voucher_type` theo credit>0; `amount = round(greatest(credit,debit),2)`; `status='PAID'`; `source = IMPORT|LEGACY`; `voucher_code` theo ROW_NUMBER. Backfill `cashflow_vouchers_garage.cashflow_management_id = coalesce(erp_bank_transaction_id, erp_cash_voucher_id)` nếu id tồn tại; FK `ON DELETE SET NULL`. `down()` gỡ FK, drop bảng.
- **Migration C** `<ts>-create-cashflow-invoice-links.ts`: `cashflow_invoice_links` (`cashflow_voucher_id` FK cascade, `invoice_id` FK `erp_invoices`, `link_source`, `note`, `created_by`, `extra_data`, `is_deleted`, timestamps), partial unique `(cashflow_voucher_id, invoice_id) WHERE is_deleted = false`. Không backfill.

### API contract

- `api/v2/cashflow-vouchers-management`: `GET /` (list), `GET column-options`, `GET dashboard-stats`, `GET partner-stats`, `GET :id`, `GET :id/posting`, `POST manual`, `PATCH :id`, `POST :id/post`, `POST :id/unpost`, `POST import`, `DELETE batch/:batchId`, `POST export/excel/background` (+ history, download), masters: `bank-accounts`, `cash-books`, `bank-account-balances`, `cash-book-balances`, `statement-files` (CRUD). Route tĩnh trước `:id`. RBAC `ErpResource.BANK_STATEMENTS` / `CASH_STATEMENTS` theo `sourceType`.
- `api/v2/cashflow-links-flow-finance`: `POST vouchers/:voucherId/invoice-links` `{invoiceIds, note?}`, `DELETE vouchers/:voucherId/invoice-links/:invoiceId`, `POST invoices/:invoiceId/voucher-links` `{voucherIds, note?}`, `POST invoice-suggestions`.
- `api/v2/cashflow-vouchers-garage` (controller trong `debts-flow-garage`): `POST :id/management-link` `{managementVoucherId}`, `DELETE :id/management-link`.

### Bảo mật & đồng thời

- [ ] `@RequirePermissions` bằng `ErpResource`/`ErpAction` chuẩn; DTO class-validator, `ParseUUIDPipe`.
- [ ] `pessimistic_write` khi link (dòng tiền + phiếu garage), import, rollback lô, post/unpost.
- [ ] SQL tham số hóa; filter qua whitelist cột của lõi.
- [ ] Audit log cho link/unlink, post/unpost, rollback lô.
- [ ] Đối chiếu `erp-api-truth/references/security-baseline.md` khi báo xong mỗi mốc.

### Rollback

Mỗi mốc là một commit riêng. Migration có `down()`; bảng V1 không bị sửa cột nên tắt module V2 + `migration:revert` là về trạng thái cũ. Projector V1→V2 có cờ env `CASHFLOW_V2_PROJECTOR_ENABLED` để tắt nhanh.

---

## 📋 Task Breakdown 3 Cấp & DoD

Đường dẫn tính từ `erp/erp-api`. Plane: `[cashflow-vouchers] X.Y.Z`, state `Backlog → Todo → In Progress → Done`, Runner: Main Agent. Ngày Plane đặt khi tạo Cycle sau `OK`.

### Mốc M1 — Lõi + Garage + DB (Phase 1)

- [x] **1.1.1 Chuẩn hóa `BaseCashflowVoucherEntity`** · DB/API · P0
  - Files: `[MODIFY]` `src/v2/core/cashflow-vouchers-core/entities/base-cashflow-voucher.entity.ts`, `[MODIFY]` `src/v2/modules/cashflow-vouchers-garage/entities/cashflow-voucher-garage.entity.ts`
  - DoD: lõi thêm `branchIds`, `partnerId`; dời `branchExternalId, caseId, licensePlate, paymentContent, payerType, erpBankTransactionId, erpCashVoucherId, isAuto*, pnl*` xuống garage (giữ `@Index`, tên cột); garage thêm `cashflowManagementId`.
  - Verify: `bun test plop-helpers/apiCoreLayout.test.mjs && bunx tsc --noEmit`
- [x] **1.1.2 Tách contract lõi / garage** · API · P0
  - Files: `[MODIFY]` `src/v2/core/cashflow-vouchers-core/contracts/cashflow-voucher.contract.ts`, `[MODIFY]` `src/v2/modules/cashflow-vouchers-garage/dto/cashflow-voucher-garage.types.ts`
  - DoD: `CreateCashflowVoucherInput` chỉ còn trường đa ngành + `branchIds`, `partnerId`; `CreateGarageCashflowVoucherInput extends` thêm trường garage.
  - Verify: `bunx tsc --noEmit`
- [x] **1.1.3 Lõi command: `normalizeBranchColumns` + hook `defaults()`** · API · P0
  - Files: `[MODIFY]` `.../services/abstract-cashflow-voucher-command.service.ts` (+ `.spec.ts`)
  - DoD: `branchId = branchIds[0] ?? branchId`, `branchIds` chứa `branchId`; bỏ `payerType` khỏi lõi, gọi `this.defaults(input)`.
  - Verify: `bunx jest src/v2/core/cashflow-vouchers-core/services/abstract-cashflow-voucher-command.service.spec.ts`
- [x] **1.1.4 Helper `applyVoucherBranchScope`** · API · P0
  - Files: `[NEW]` `src/v2/core/cashflow-vouchers-core/helpers/voucher-branch-scope.helper.ts` (+ `.spec.ts`), export trong `index.ts`
  - DoD: nhận `branchId` đơn hoặc `branchIds[]` + `__BLANK__`; dùng trong `load()` của lõi.
  - Verify: `bunx jest src/v2/core/cashflow-vouchers-core`
- [x] **1.1.5 Garage command override `defaults()`** · API · P0
  - Files: `[MODIFY]` `src/v2/modules/cashflow-vouchers-garage/services/cashflow-voucher-garage-command.service.ts` (+ `.spec.ts`)
  - DoD: `payerType` mặc định `KH` ở garage; hành vi tạo phiếu không đổi.
  - Verify: `bunx jest src/v2/modules/cashflow-vouchers-garage/services/cashflow-voucher-garage-command.service.spec.ts`
- [x] **1.1.6 Hồi quy garage + debts-flow-garage** · QC · P0
  - Files: chỉ sửa nếu spec gãy do dời cột (`garage-debts-flow.service.ts`, `legacy-*`).
  - Verify: `bunx jest src/v2/modules/cashflow-vouchers-garage src/v2/modules/debts-flow-garage`
- [x] **1.2.1 Migration A (garage)** · DB · P0
  - Files: `[NEW]` `src/migrations/<ts>-upgrade-cashflow-vouchers-garage-branch-ids.ts` (+ `.spec.ts`)
  - Verify: `bunx jest src/migrations/<ts>-upgrade-cashflow-vouchers-garage-branch-ids.spec.ts`
- [x] **1.2.2 Entity `CashflowVoucherManagement` + Migration B** · DB · P0
  - Files: `[NEW]` `src/v2/modules/cashflow-vouchers-management/entities/cashflow-voucher-management.entity.ts`, `[NEW]` `src/migrations/<ts>-create-cashflow-vouchers-management.ts` (+ `.spec.ts`)
  - DoD: backfill 1:1 UUID, mã ROW_NUMBER, nối `cashflow_management_id` cho garage.
  - Verify: `bunx jest src/migrations/<ts>-create-cashflow-vouchers-management.spec.ts`
- [x] **1.2.3 Entity `CashflowInvoiceLink` + Migration C** · DB · P0
  - Files: `[NEW]` `src/v2/modules/cashflow-vouchers-management/entities/cashflow-invoice-link.entity.ts`, `[NEW]` `src/migrations/<ts>-create-cashflow-invoice-links.ts` (+ `.spec.ts`)
  - Verify: `bunx jest src/migrations/<ts>-create-cashflow-invoice-links.spec.ts`
- [x] **1.2.4 Đăng ký entity + chạy migration trên `erp_demo` + đối soát** · DB · P0
  - Files: `[MODIFY]` `src/db/data-source.ts`
  - DoD: báo anh `current_database()` trước khi chạy; `bun run migration:run` (sau khi xác nhận `erp_demo`) PASS; số dòng + `sum(debit)`, `sum(credit)` khớp `erp_bank_transactions`; mã phiếu không trùng; `down()` thử revert rồi run lại PASS.
  - Verify: `bun run migration:show` + SQL đối soát
- [x] **1.2.5 Fix audit M1** (KINDU-4088, phát sinh từ `/erp-local-changes-audit`) · API · P0 — `legacy-projector.service.ts` ghi `branchIds` qua `normalizeBranchColumns`; `branch-reference.service.ts` nhận `cashflow_vouchers_management`, khớp `branch_id` hoặc `branch_ids` cho cả garage. Verify: spec 2 file (19 test PASS).
- **Cổng M1**: `bun run type:check`, scanner `--strict`; commit + push khi anh đồng ý; CI xanh.

### Mốc M2 — API đọc `cashflow-vouchers-management` (Phase 2)

- [x] **2.1.1 DTO query + response** · API · P0 — `[NEW]` `dto/query-cashflow-management.dto.ts`, `dto/cashflow-management-response.dto.ts`; Verify `bunx tsc --noEmit`
- [x] **2.1.2 Mapper + filter helper** · API · P0 — `[NEW]` `helpers/cashflow-management.mapper.ts`, `helpers/cashflow-management-columns.ts` (+ spec); DoD whitelist cột, GMT+7, `__BLANK__`; Verify `bunx jest src/v2/modules/cashflow-vouchers-management/helpers`
- [x] **2.2.1 `CashflowManagementQueryService extends AbstractCashflowVoucherQueryService`** · API · P0 — `[NEW]` `services/cashflow-management-query.service.ts` (+ spec); list, column-options, summaries (`creditAmount`, `debitAmount`, `amount`)
- [x] **2.2.2 `CashflowManagementDetailService`** · API · P0 — `[NEW]` `services/cashflow-management-detail.service.ts` (+ spec); `linkedInvoices` = link ∪ netoff (`kind`), `linkedGarageVouchers`
- [x] **2.2.3 `CashflowAnalyticsService`** · API · P1 — `[NEW]` `services/cashflow-analytics.service.ts` (+ spec); dashboard-stats (in/out/net, trend 6 tháng, breakdown, top 10), partner-stats
- [x] **2.3.1 Facade + controller đọc + module + wiring** · API · P0 — `[NEW]` `cashflow-vouchers-management.facade.ts`, `controllers/cashflow-management-read.controller.ts` (+ spec), `cashflow-vouchers-management.module.ts`, `[MODIFY]` `src/app.module.ts`; Verify `bunx jest src/v2/modules/cashflow-vouchers-management/controllers`
- **Cổng M2**: smoke GET trên API (`PORT=10003`, DB test); commit + CI.

### Mốc M3 — API ghi + ranh giới V1 (Phase 2)

- [x] **2.4.1 `LegacyBankTransactionMirrorService` (V2→V1)** — `[NEW]` `legacy/legacy-bank-transaction-mirror.service.ts` (+ spec); upsert cùng UUID trong `manager` của transaction (create, update, import lô, xóa mềm lô)
- [x] **2.4.2 `LegacyBankTransactionProjectorService` (V1→V2)** — `[NEW]` `legacy/legacy-bank-transaction-projector.service.ts` (+ spec); idempotent theo id, transaction riêng, tắt bằng env
- [x] **2.4.3 Hook projector sau commit ở V1** — `[MODIFY]` `src/bank-transactions-core/services/transaction-import.service.ts`, `src/bank-transactions-core/bank-transactions-core.service.ts`; Verify `bunx jest --findRelatedTests` 2 file
- [x] **2.4.4 `ManagementVoucherCodeService` + `CashflowManagementCommandService`** — `[NEW]` 2 service (+ spec); tạo tay, cập nhật (`note`, `partnerId`, `branchIds`, cặp `classification/purpose`, khóa `description`), gọi mirror
- [x] **2.4.5 `CashflowImportService`** — `[NEW]` (+ spec); dùng lại parser BIDV/TCB/Cash qua `legacy/legacy-statement-parsers.ts` (ranh giới import V1), ≤5 file, khử trùng `referenceNumber`/fingerprint, `importBatchId`, rollback lô
- [x] **2.4.6 `CashflowMasterService`** — `[NEW]` (+ spec) + entity map 5 bảng master hiện có (chỉ ánh xạ, không bảng mới); CRUD + xóa mềm + số dư theo kỳ
- [x] **2.4.7 Controller ghi + masters** — `[NEW]` `controllers/cashflow-management-command.controller.ts`, `controllers/cashflow-masters.controller.ts` (+ spec)
- [x] **2.4.8 `CashflowPostingService`** — `[NEW]` (+ spec); `getPosting/post/unpost` chia theo `branchIds`, `pessimistic_write`, độc lập link HĐ
- [x] **2.4.9 Xuất Excel nền** — `[NEW]` `services/cashflow-management-export.service.ts` (+ spec) nối `BankStatementsExportJobsService`; endpoint export trong controller ghi
- **Cổng M3**: smoke tạo tay → mirror V1 → import → rollback lô; commit + CI.

### Mốc M4 — Link HĐ + link garage (Phase 2)

- [x] **2.6.1 `cashflow-links-flow-core`** — `[NEW]` `src/v2/core/cashflow-links-flow-core/` (manifest `orchestrator`, `contracts/cashflow-links-flow.contract.ts`, `services/abstract-cashflow-links-flow.service.ts` + spec, `index.ts`); Verify `bun test plop-helpers/apiCoreLayout.test.mjs`
- [x] **2.6.2 `FinanceInvoiceLinkAdapter`** — `[NEW]` `src/v2/modules/cashflow-links-flow-finance/adapters/finance-invoice-link.adapter.ts` (+ spec); dùng `NETOFF_BLOCKED_TAX_STATUSES`
- [x] **2.6.3 Scorer + gợi ý** — `[NEW]` `helpers/cashflow-invoice-link-scorer.helper.ts`, `services/cashflow-link-suggestion.service.ts` (+ spec); tham khảo `src/bank-transactions-core/utils/cash-invoice-matcher.ts`, `cashflow-invoice-link-classifier.ts`
- [x] **2.6.4 `CashflowLinksFlowFinanceService` + integration spec** — chứng minh 0 dòng mới ở `erp_invoice_voucher_netoff` và `erp_journal_entries`
- [x] **2.6.5 Controller + module + wiring** — `[NEW]` controller (+ spec), module, `[MODIFY]` `src/app.module.ts`
- [x] **2.7.1 `GarageVoucherManagementLinkService`** — `[NEW]` `src/v2/modules/debts-flow-garage/services/garage-voucher-management-link.service.ts` (+ spec); trong `runInTransaction`: khóa phiếu + dòng tiền, kiểm chiều RECEIPT↔credit / PAYMENT↔debit, chưa hủy, ghi `cashflow_management_id` + `erp_bank_transaction_id` hoặc `erp_cash_voucher_id` theo `source_type`, gọi `LegacyKgaraMirrorService`
- [x] **2.7.2 Endpoint link/unlink garage** — `[MODIFY]` `src/v2/modules/debts-flow-garage/controllers/cashflow-voucher-commands.controller.ts`, `debts-flow-garage.module.ts`; Verify `bunx jest src/v2/modules/debts-flow-garage/controllers`
- [x] **2.7.3 Traceability** — `[MODIFY]` `src/common/services/document-traceability-order.reader.ts` (+ spec); cạnh "Hóa đơn liên kết" (khử trùng với cạnh NET_OFF) và phiếu garage ↔ dòng tiền

### Phase 3 — QC & Knowledge Sync

- [x] **3.1.1 Structure + type** — `bun .agents/skills/erp-api-structure/scripts/scan-oversized-files.ts --path=src/v2 --strict && bun test plop-helpers/apiCoreLayout.test.mjs && bun run type:check`
- [x] **3.1.2 Smoke API** — `[NEW]` `test/smoke/cashflow-vouchers-management.smoke.mjs`: list có `branchIds` → tạo tay → kiểm mirror V1 → link HĐ (netoff count không đổi) → link phiếu garage → gỡ link. Chạy trên `erp_demo`, tài khoản `ai-test-*`, `E2E_PASSWORD` từ `.env`.
- [ ] **3.1.3 Final Gate** — commit → `git pull --rebase github-industries erp-master` → push → CI xanh trên commit cuối.
- [x] **3.2.1 Module skills** — `[MODIFY]` `.agents/skills/modules/cashflow-vouchers-core/SKILL.md`, `cashflow-vouchers-garage`, `debts-flow-garage`, `bank-statement`; `[NEW]` `cashflow-vouchers-management`, `cashflow-links-flow-finance`; chạy `sync-agents.sh --sync` (sửa luôn DRIFT có sẵn: `spreadsheet-personal` thiếu trong module-map) và `validate-agent-system.sh`.
- [x] **3.2.2 Lưu plan + walkthrough + AFFiNE** — `.agents/plans/cashflow-vouchers-management-v2/implementation_plan.md`, `walkthrough.md`; kiểm note AFFiNE tương ứng (nếu có thì cập nhật, không có thì ghi trong báo cáo).

---

## 🧪 Verification tổng (chỉ chạy sau `OK`)

1. Từng task: lệnh hẹp như trên (cấm `vitest`, cấm full jest ở task nhỏ).
2. Mỗi mốc: `bun run type:check` + scanner `--strict` + spec của mốc; CI GitHub xanh sau push.
3. DB: chỉ `erp_demo`, kiểm `SELECT current_database();` và báo anh trước mọi lần ghi.
4. Smoke `test/smoke/cashflow-vouchers-management.smoke.mjs` trên `http://localhost:10003`.

## ⏸️ Session Checkpoint
- **Active Task**: 3.1.3 (KINDU-4080) Final Gate, chờ anh cho push
- **Tiến độ**: M1 commit `793f6751`; M2 (KINDU-4041, 4055..4060) Done, commit local, chưa push theo yêu cầu anh. API đọc `api/v2/cashflow-vouchers-management`: list/column-options/dashboard-stats/partner-stats/:id; quyền nguồn BANK/CASH thu hẹp theo RBAC (`CashflowSourceAccessService`). Smoke `test/smoke/cashflow-vouchers-management.smoke.mjs` mục A 18/18 PASS trên `erp_demo` (port 10003); jest module + lõi 48/48. M3 (KINDU-4042, 4061..4069) Done, commit local: mirror V2→V1, projector V1→V2 (hook ở V1 service/import), tạo tay, sửa nhãn, import + rollback lô, masters + số dư, posting, export Excel nền. Smoke mục A+B 40/40 PASS trên `erp_demo` (`CASHFLOW_SMOKE_WRITE=1`, dòng [SMOKE] đã xóa mềm); jest 43 suite PASS.
- **Ghi chú M3**: audit đã có sẵn qua `GlobalAuditInterceptorV2` (bảng `audit_logs`, mọi lệnh ghi `/api/v2`); M4 gắn thêm `@AuditLog({ actionType })` cho manual/import/rollback/post/unpost/link; export chỉ kèm cấn trừ V1 (chưa kèm link-only, bổ sung ở M4); 3 giao dịch TCB 00:49–02:04 ngày 01/11 V2 tính vào tháng 11 (giờ VN), V1 tính vào tháng 10 (UTC).
- **Ghi chú dữ liệu**: 168 dòng BANK cũ lưu giờ VN ≥ 17h hiển thị lệch +1 ngày ở cả V1 và V2; chưa sửa, chờ anh quyết.
- **M4** (KINDU-4043, 4070..4077) Done, commit local: lõi `cashflow-links-flow-core` (plop orchestrator, `linkPairs`/`unlinkPair`, khóa dòng tiền rồi đích theo id), module `cashflow-links-flow-finance` (route `api/v2/cashflow-links-flow-finance`: POST `vouchers/:id/invoice-links`, DELETE `vouchers/:id/invoice-links/:invoiceId`, POST `invoices/:id/voucher-links`, GET `vouchers/:id/invoice-suggestions` (đổi từ POST trong plan sang GET vì chỉ đọc)); chỉ ghi `cashflow_invoice_links` (ON CONFLICT partial unique), chặn HĐ 4/6; quyền theo nguồn + `INVOICES READ`. Garage: `POST/DELETE api/v2/cashflow-vouchers-garage/:id/management-link` (controller riêng `GarageManagementLinkController`), ghi `cashflow_management_id` + `erp_bank_transaction_id`/`erp_cash_voucher_id`, mirror kgara + settlement; response phiếu garage thêm `cashflowManagementId`. Traceability: cạnh `CASHFLOW_LINK` (khử trùng NET_OFF), `BANK_GARAGE_CASE_SQL` thêm nhánh phiếu garage gắn qua `cashflow_management_id` (sổ quỹ). Smoke A+B+C+D 52/52 PASS trên `erp_demo`; jest 106 suite / 686 test.
- **Ghi chú M4**: `erp_demo` có 4 dòng tiền bị phiếu garage gắn vượt số tiền (dư 16.360.380đ, dữ liệu cũ); link mới bị chặn khi vượt, link lại đúng dòng vẫn idempotent. Web cần thêm `CASHFLOW_LINK` vào union `TraceabilityRelationType` (plan UI). Đối tác hóa đơn suy theo MST (4.513/4.940 HĐ có đối tác V2 trên `erp_demo`).
- **Phase 3**: 3.1.1, 3.1.2, 3.2.1, 3.2.2 Done (commit local). Module skill mới `cashflow-vouchers-management`, `cashflow-links-flow-finance`; cập nhật `cashflow-vouchers-core`, `cashflow-vouchers-garage`, `debts-flow-garage`, `bank-statement`; sync-agents + validate PASS. AFFiNE không có note tương ứng (chỉ có plan cũ và spec bản in QR garage), không cập nhật. Sync cũng sửa DRIFT module-map của erp-web (chưa commit ở erp-web).
- **Tiếp theo**: 3.1.3 Final Gate: `git pull --rebase github-industries erp-master` → push → CI xanh, chỉ khi anh cho push.
