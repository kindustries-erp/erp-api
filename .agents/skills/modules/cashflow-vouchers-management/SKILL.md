---
name: cashflow-vouchers-management
description: Module dòng tiền V2 (api/v2/cashflow-vouchers-management) - sao kê ngân hàng và sổ quỹ trên bảng cashflow_vouchers_management, kế thừa cashflow-vouchers-core; đọc (list, column-options, detail có linkedInvoices và linkedGarageVouchers, dashboard-stats, partner-stats), ghi (tạo tay, sửa nhãn, import BIDV/TCB/Cash, rollback lô, hạch toán, xuất Excel nền), danh mục tài khoản, sổ quỹ, số dư; mirror sang erp_bank_transactions và projector ngược nằm trong legacy/. Đọc trước khi sửa sao kê/sổ quỹ V2.
---

# cashflow-vouchers-management (src/v2/modules/cashflow-vouchers-management)

Bản V2 của Cashflow V1 (`bank-transactions-core`, skill `bank-statement`). V2 là nơi ghi chính; V1 vẫn chạy song song và giữ nguyên hành vi. Plan: `.agents/plans/cashflow-vouchers-management-v2` (KINDU-4040..4044).

## 1. Bảng và migration
- `cashflow_vouchers_management` (entity `CashflowVoucherManagement`, kế thừa `BaseCashflowVoucherEntity`): cột lõi (`branch_id`, `branch_ids uuid[]`, `partner_id` FK `erp_business_partners`, `voucher_code` unique, `voucher_type`, `status`, `trans_date`, `amount`) + cột NH/quỹ (`source_type` BANK|CASH, `bank_account_id`, `cash_book_id`, `stt`, `seq_no`, `transacted_at`, `efd_date`, `reference_number`, `debit_amount`, `credit_amount`, `balance`, `description`, `correspondent_*`, `category_id`, `cashflow_classification`, `cashflow_purpose`, `import_batch_id`).
- Migration `20261210101000-create-cashflow-vouchers-management`: backfill 1:1 cùng `id` từ `erp_bank_transactions`; `voucher_type` theo `credit > 0`; `amount = round(greatest(credit, debit), 2)`; `status = PAID`; mã `BNK|CSH-yyyymmdd-NNNN` theo `ROW_NUMBER()` trong ngày + nguồn (sắp `trans_date, stt, id`). Nối `cashflow_vouchers_garage.cashflow_management_id` từ `erp_bank_transaction_id`/`erp_cash_voucher_id`.
- `cashflow_invoice_links` (migration `20261210102000`, entity `CashflowInvoiceLink`): link-only dòng tiền ↔ HĐ, partial unique `(cashflow_voucher_id, invoice_id) WHERE is_deleted = false`. Ghi qua `cashflow-links-flow-finance`.
- Ngày giao dịch lấy theo cách V1 hiển thị (`trans_date` timestamp không tz). Dữ liệu V1 cũ lưu lẫn UTC và giờ VN: 168 dòng BANK có giờ VN ≥ 17h đang hiện sang ngày sau ở cả V1 và V2 (chưa sửa, chờ chốt).

## 2. Route (`api/v2/cashflow-vouchers-management`, route tĩnh trước `:id`)
- Đọc: `GET /`, `GET column-options`, `GET dashboard-stats`, `GET partner-stats`, `GET :id`, `GET :id/posting`.
- Ghi: `POST manual`, `POST import`, `DELETE batch/:batchId` (rollback lô, xóa mềm), `PATCH :id` (nhãn: `note`, `partnerId`, `branchIds`, cặp `classification/purpose`; `description` gốc bị khóa), `POST :id/post`, `POST :id/unpost`.
- Xuất: `export/excel` → `POST background`, `GET background/history`, `GET background/:jobId/download` (job nền qua `export-jobs-bank-statements`). File xuất chỉ có cấn trừ V1, chưa có link-only.
- Danh mục: `bank-accounts`, `cash-books`, `bank-account-balances`, `cash-book-balances`, `statement-files` (CRUD, xóa mềm). Entity master dùng lại của V1 qua `legacy/legacy-cashflow-masters.ts`, không có bảng mới.
- Quyền theo nguồn (`CashflowSourceAccessService`): BANK → `ErpResource.BANK_STATEMENTS`, CASH → `CASH_STATEMENTS`. Không chọn nguồn thì list chỉ trả nguồn người dùng có quyền. Header `x-erp-branch-id` không bắt buộc; lọc theo `branch_id` hoặc `branch_ids`.
- List v2: `{items, pagination, summaries: {creditAmount, debitAmount, amount}}`; filter qua whitelist `helpers/cashflow-management-columns.ts` (GMT+7, đa từ khóa, `__BLANK__`).
- Detail: `linkedInvoices` = link-only (`kind: LINK`) ∪ cấn trừ V1 `erp_invoice_voucher_netoff` (`kind: NET_OFF`, chỉ đọc; không backfill vì garage vẫn tạo netoff hằng ngày); `linkedGarageVouchers` theo `cashflow_management_id`.
- Mỗi dòng list có `invoices` (link ∪ cấn trừ, một truy vấn cho cả trang), `accountName`, `partnerMasterName`; cột lọc `linkStatus` (`LINKED`/`UNLINKED`) và `invoiceNo`. `partner_name` là tên đối ứng chép từ sao kê, không đổi khi sửa `partnerId`. Cột lọc/sắp `partnerName` dùng `PARTNER_DISPLAY_SQL` (danh mục theo `partner_id`, rồi `partner_name`, rồi `correspondent_name`).
- `@AuditLog` actionType: CREATE_MANUAL, IMPORT_STATEMENT, ROLLBACK_BATCH, UPDATE_LABELS, POST_JOURNAL, UNPOST_JOURNAL (ghi `audit_logs` qua `GlobalAuditInterceptorV2`).

## 3. Ranh giới V1 (`legacy/`, gỡ khi tắt V1)
- `LegacyBankTransactionMirrorService` (V2 → V1): upsert `erp_bank_transactions` cùng UUID trong `manager` của transaction lệnh ghi (tạo tay, sửa, import lô, xóa mềm lô). 34 file V1 còn đọc bảng này (công nợ HĐ, dashboard, kgara).
- `LegacyBankTransactionProjectorService` (V1 → V2): gọi sau commit ở `bank-transactions-core.service.ts` và `transaction-import.service.ts`; transaction riêng, idempotent theo id, lỗi chỉ log. Tắt bằng `CASHFLOW_V2_PROJECTOR_ENABLED=false`.
- Đổi category ở `module-config` (`module-entity-value.service.ts`, loại `BANK_TXN`) cũng gọi `projectSafely` sau commit.
- Script chạy tay (ghi chú, netoff) vẫn ghi thẳng bảng V1, không qua projector: sau khi chạy cần chiếu lại sang V2.
- UI: erp-web `src/v2/modules/cashflow-vouchers-management` (route `/cashflow-management-v2`, chỉ admin).
- Parser BIDV/TCB/Cash dùng lại của V1 qua `legacy/legacy-statement-parsers.ts`; khử trùng theo `referenceNumber`/fingerprint, mỗi lô có `importBatchId`.

## 4. Thành phần
- Facade đọc `cashflow-vouchers-management.facade.ts`, facade ghi `-write.facade.ts`.
- Service: query, detail, analytics, command, import, posting (`getPosting/post/unpost` chia theo `branchIds`, `pessimistic_write`, độc lập link HĐ), export, master, master-balance, source-access, `ManagementVoucherCodeService` (cùng quy tắc mã với backfill).
- Export cho module khác: `ManagementVoucherLinkAdapter` (ở `cashflow-links-flow-finance`) đọc/khóa dòng bằng SQL riêng; `debts-flow-garage` khóa dòng bằng `helpers/garage-management-link.sql.ts`.

## 5. Kiểm thử
- Jest: `bunx jest src/v2/modules/cashflow-vouchers-management`.
- Smoke (CÓ GHI DB, không chạy production): `test/smoke/cashflow-vouchers-management.smoke.mjs` phần A (đọc), B (tạo tay → mirror V1 → import → rollback), C (link HĐ), D (link phiếu garage). Dòng thử bị xóa mềm. Kết quả 2026-12-10 trên `erp_demo`: 52/52.
