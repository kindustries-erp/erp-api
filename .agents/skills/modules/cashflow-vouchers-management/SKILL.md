---
name: cashflow-vouchers-management
description: Module dòng tiền V2 (api/v2/cashflow-vouchers-management) - sao kê ngân hàng và sổ quỹ trên bảng cashflow_vouchers_management, kế thừa cashflow-vouchers-core; đọc (list, column-options, detail có linkedInvoices và linkedGarageVouchers, dashboard-stats, partner-stats), ghi (tạo tay, sửa nhãn, import BIDV/TCB/Cash, rollback lô, hạch toán, xuất Excel nền), danh mục tài khoản, sổ quỹ, số dư; không còn mirror hay projector V1. Đọc trước khi sửa sao kê/sổ quỹ V2.
---

# cashflow-vouchers-management (src/v2/modules/cashflow-vouchers-management)

Bản V2 của Cashflow V1 (`bank-transactions-core`, skill `bank-statement`). V2 là nơi ghi chính và độc lập: không mirror sang V1, không chiếu ngược từ V1; V1 chỉ còn để xem. Plan: `.agents/plans/cashflow-vouchers-management-v2` (KINDU-4040..4044); đợt Excel link-only: `.agents/plans/cashflow-management-write-v2` (KINDU-4283..4305).

## 0. Bảng V2 riêng (2026-12-16, KINDU-4885)
- Danh mục dùng bảng `finance_bank_accounts`, `finance_cash_books`, `finance_bank_account_balances`, `finance_cash_book_balances`, `finance_statement_files` (migration `20261216101000`, copy một lần từ V1, giữ id). FK `bank_account_id`, `cash_book_id` trỏ sang các bảng này; V2 không còn đọc `erp_bank_*`, `erp_cash_books`.
- Parser TCB/BIDV/Cash, builder Excel và hằng số phân loại nằm trong module (`parsers/`, `export/`, `constants/`), không import `@/bank-transactions-core`.
- Ngoại lệ còn lại: helper QR garage (`kgara-api-core`) và entity `ErpChartOfAccount`.

## 1. Bảng và migration
- `cashflow_vouchers_management` (entity `CashflowVoucherManagement`, kế thừa `BaseCashflowVoucherEntity`): cột lõi (`branch_id`, `branch_ids uuid[]`, `partner_id` FK `business_partners_management`, `voucher_code` unique, `voucher_type`, `status`, `trans_date`, `amount`) + cột NH/quỹ (`source_type` BANK|CASH, `bank_account_id`, `cash_book_id`, `stt`, `seq_no`, `transacted_at`, `efd_date`, `reference_number`, `debit_amount`, `credit_amount`, `balance`, `description`, `correspondent_*`, `category_id`, `cashflow_classification`, `cashflow_purpose`, `import_batch_id`).
- Migration `20261210101000-create-cashflow-vouchers-management`: backfill 1:1 cùng `id` từ `erp_bank_transactions`; `voucher_type` theo `credit > 0`; `amount = round(greatest(credit, debit), 2)`; `status = PAID`; mã `BNK|CSH-yyyymmdd-NNNN` theo `ROW_NUMBER()` trong ngày + nguồn (sắp `trans_date, stt, id`). Nối `cashflow_vouchers_garage.cashflow_management_id` từ `erp_bank_transaction_id`/`erp_cash_voucher_id`.
- Chống trùng sao kê ở DB: cột `dedupe_key` (migration `20261215100000`) + unique từng phần theo tài khoản/sổ quỹ. Khóa = `statementKey` (số tham chiếu, hoặc thời điểm+ghi+có+diễn giải); dòng giống hệt lần thứ n trong cùng tài khoản thêm `#n` nên import lại cùng file ra cùng khóa. Phiếu tạo tay để null. Import song song trùng khóa trả 409.
- `cashflow_invoice_links` (migration `20261210102000`, entity `CashflowInvoiceLink`): link-only dòng tiền ↔ HĐ, partial unique `(cashflow_voucher_id, invoice_id) WHERE is_deleted = false`. Ghi qua `cashflow-links-flow-finance`.
- Thời gian: `transacted_at` là thời điểm thật, `trans_date` là ngày giờ VN của nó, `efd_date` là 00:00 giờ VN của ngày ghi sổ; sổ quỹ là 00:00 giờ VN. `trans_date` của V1 (không tz) lưu lẫn giờ VN (dòng nhập trước bản sửa 02/08/2026) và UTC, nên migration `20261210101000` cộng dư 7 tiếng cho dòng cũ.
- Sửa bằng `scripts/repair-statements-from-v1.ts` (KINDU-5369, quy tắc ở `statement-v1-repair.plan.ts`, mặc định chạy thử, `--apply --confirm=<DB>`, `--revert=<file>`): đối soát V1, sửa ngày giờ và mã phiếu, rã cấn trừ và liên kết phiếu garage. `erp_greenway_production` đã chạy 2026-12-20 (1.605 dòng, 274 đổi ngày, đảo 2.017 cấn trừ, gỡ 149 phiếu garage); DB khác chưa chạy, mỗi DB cần duyệt và backup riêng. Sau khi rã **không chạy lại** script migrate garage `v1-migration` vì nó gắn lại liên kết cũ.

## 2. Route (`api/v2/cashflow-vouchers-management`, route tĩnh trước `:id`)
- Đọc: `GET /`, `GET column-options`, `GET dashboard-stats`, `GET partner-stats`, `GET :id`, `GET :id/posting`, `GET :id/traceability-graph` (sơ đồ chứng từ liên kết, quyền và chi nhánh như chi tiết; bộ đọc ở `document-graph-finance`).
- `GET purpose-accounts` (KINDU-7241): tài khoản của từng mục đích theo chiều `{purpose, direction, accountCode, accountName}[]`, lấy từ quy tắc hạch toán; mục đích chưa khai thì không trả về.
- Ghi: `POST manual`, `POST import`, `DELETE batch/:batchId` (rollback lô, xóa mềm; bị chặn khi lô còn link HĐ, cấn trừ, phiếu garage hoặc bút toán `PENDING`/`POSTED` ở `journal_entries_finance`, phải từ chối/hủy ở Nhật ký chung trước), `PATCH :id` (nhãn: `note`, `partnerId`, `branchIds`, cặp `classification/purpose`; `description` gốc bị khóa), `POST :id/post`, `POST :id/unpost`.
- Import (`CashflowImportController`, chi tiết mục 3b): `GET import/template`, `POST import/preview`, `GET import/batches`, `GET import/batches/:batchId/files/:fileId`, `GET import/gaps` (khoảng thiếu sao kê).
- `POST :id/post`, `:id/unpost` ghi sổ V2 (`journal_entries_finance`). `PATCH :id` phát `DOCUMENT_CHANGED` (`CASHFLOW`); `posting-flow-finance` nghe và dựng lại bút toán chờ duyệt.
- Xuất: `export/excel` → `POST background`, `GET background/history`, `GET background/:jobId/download` (job nền qua `export-jobs-bank-statements`, cùng SSE `export/excel/progress/stream`, processId `bank-statement-xlsx-export`). File 25 cột như V1; hóa đơn gồm cấn trừ sổ V2 (`NET_OFF`) và link-only (`LINK`, cột "Số tiền cấn trừ" = 0): `EXPORT_LINKS_SQL` + `mergeInvoiceDetails` (`cashflow-management-export.service.ts`), hóa đơn có cả hai nguồn giữ một dòng NET_OFF. `date_from`/`date_to` so với `trans_date` (kiểu `date`, giờ VN), gồm cả hai đầu nên `date_to` ngày trần đã gồm ngày cuối. Cùng tham số xuất thì API tái dùng file cũ (`reused: true`), kể cả khi vừa thêm dòng mới.
- Danh mục: `bank-accounts`, `cash-books`, `bank-account-balances`, `cash-book-balances`, `statement-files` (CRUD, xóa mềm). Bảng ở mục 0. `bank-accounts`/`cash-books` trả `lastUploadDate` (lô import mới nhất chưa hoàn tác) và `lastStatementDate` (giao dịch mới nhất đã import, không tính nhập tay).
- Quyền theo nguồn (`CashflowSourceAccessService`): BANK → `ErpResource.BANK_STATEMENTS`, CASH → `CASH_STATEMENTS`. Không chọn nguồn thì list chỉ trả nguồn người dùng có quyền. Header `x-erp-branch-id` không bắt buộc; lọc theo `branch_id` hoặc `branch_ids`.
- List v2: `{items, pagination, summaries: {creditAmount, debitAmount, amount}}`; filter qua whitelist `helpers/cashflow-management-columns.ts` (GMT+7, đa từ khóa, `__BLANK__`). Khóa `periodDate` (cột Kỳ của web, KINDU-6971) lọc cùng cột với `transDate`; deploy API trước web.
- Detail: `linkedInvoices` = link-only (`kind: LINK`) ∪ cấn trừ sổ V2 `finance_netoff_allocations` (`kind: NET_OFF`, chỉ đọc, mỗi cặp một dòng); `linkedGarageVouchers` theo `cashflow_management_id`.
- Mỗi dòng list có `invoices` (link ∪ cấn trừ, một truy vấn cho cả trang), `accountName`, `partnerMasterName`; cột lọc `linkStatus` (`LINKED`/`UNLINKED`) và `invoiceNo`. `partner_name` là tên đối ứng chép từ sao kê, không đổi khi sửa `partnerId`. Cột lọc/sắp `partnerName` dùng `PARTNER_DISPLAY_SQL` (danh mục theo `partner_id`, rồi `partner_name`, rồi `correspondent_name`).
- `@AuditLog` actionType: CREATE_MANUAL, IMPORT_STATEMENT, ROLLBACK_BATCH, UPDATE_LABELS, POST_JOURNAL, UNPOST_JOURNAL (ghi `audit_logs` qua `GlobalAuditInterceptorV2`).

## 3. Ranh giới V1
- Đã gỡ `LegacyBankTransactionMirrorService` (V2 → V1) và `LegacyBankTransactionProjectorService` (V1 → V2). Sao kê nhập ở V1 sau mốc đóng băng không vào V2; V2 ghi bảng V2 và không có bản sao `erp_bank_transactions`.
- UI: erp-web `src/v2/modules/cashflow-vouchers-management` (route `/cashflow-management-v2`, chỉ admin).
- Chưa có route xóa từng dòng nhập tay (V1 lẫn V2); chỉ rollback theo lô import. Dòng thử phải xóa mềm bằng SQL ở `cashflow_vouchers_management`.

## 3b. Import sao kê (2026-12-18)

- Luồng: `CashflowImportReaderService` đọc file, `planImport` (`import/statement-import.planner.ts`, hàm thuần) so với DB, rồi `import/preview` trả kết quả hoặc `import` ghi. Hai đường dùng chung planner; `import` khóa tài khoản và tính lại, không tin kết quả từ client.
- Multipart: `files` (tối đa 5, mỗi tệp 10 MB, `.xlsx`/`.csv`), `bankAccountId` hoặc `cashBookId`, `branchId` tùy chọn; `import` thêm `skipKeys` (chuỗi JSON mảng khóa). **Không nhận `sourceType`** (400).
- Nhận dạng: có cặp header "Tiền vào" + "Tiền ra" là file mẫu (dùng cho mọi ngân hàng và sổ quỹ); còn lại theo mã ngân hàng (TCB, BIDV) hoặc `parseCashXlsx`. Ngân hàng khác không dùng file mẫu thì báo lỗi.
- Mã `BNK`, `CSH`: `ManagementVoucherCodeService.lockSeries` khóa dãy số theo nguồn ở đầu transaction, trước khi khóa tài khoản, cho cả `POST manual` và `import`. Hai người import cùng ngày thì người sau chờ người trước xong, không còn báo 409 vì trùng mã.
- File mẫu dựng ở `statement-template.builder.ts`; cột khai ở `statement-template.schema.ts`. Dòng sai trong file mẫu chặn cả lần import. Dòng có tiền mà parser ngân hàng không đọc được là cảnh báo (`issues`), không ghi.
- Trạng thái dòng: `DUPLICATE` (cùng số tham chiếu, chiều, số tiền), `UPDATE` (cùng số tham chiếu và chiều, mỗi bên còn một dòng, số khác), `SUSPECT` (cùng ngày, chiều, số tiền, khác khóa, ít nhất một bên thiếu số tham chiếu hoặc là nhập tay), còn lại `NEW`. Các tệp trong một lần được gộp, dòng chung ghi một lần. API vẫn ghi `SUSPECT` nếu client không gửi khóa trong `skipKeys`; giao diện mặc định gửi bỏ qua.
- Số dư tài khoản = số dư đầu kỳ + thu − chi của dòng chưa xóa, **không** lấy cột `balance` trong file. `balanceCheck` chỉ cảnh báo khi số dư trong file đứt quãng hoặc số cuối lệch số tự tính.
- Bảng `finance_import_batches` (migration `20261218150000`, có backfill từ `import_batch_id` cũ): `id` chính là `import_batch_id`; hoàn tác ghi `rolled_back_at`/`rolled_back_by`. Lô cũ không có file gốc và thường không có người nhập.
- File gốc lưu ở `file_attachments` owner `CASHFLOW_IMPORT_BATCH`, sau khi dữ liệu đã ghi; lưu lỗi thì import vẫn thành công và trả `filesStored: false`.
- Khoảng thiếu sao kê: `findStatementGaps` (`import/statement-gaps.ts`, hàm thuần), dùng cho `GET import/gaps?bankAccountId|cashBookId` và `gapsAfter` của `import/preview` (tính cả dòng sắp ghi, chưa tính dòng nghi trùng). Trả `COMPLETE` | `GAPS` | `NO_BALANCE` và từng khoảng `OPENING` | `BETWEEN` | `WITHIN_DAY`; `amount` là thu − chi của phần thiếu, `null` khi không chắc.
  - So số dư **theo ngày**, không so từng dòng theo giờ: nhiều giao dịch trùng giây nên so từng dòng báo giả. Dòng không có số dư (nhập tay) được trừ vào phần lệch. Không lọc theo chi nhánh, vì lọc sinh khoảng thiếu giả.
  - Không dò được: đoạn thiếu có tổng thu bằng tổng chi; đoạn sau giao dịch mới nhất; tài khoản không có cột số dư (sổ quỹ hiện nay). Chỉ cảnh báo, không chặn import, không đổi cách tính số dư.
  - Theo ngày giao dịch mà thấy thiếu thì thử lại theo ngày ghi sổ (`efd_date`); nối liền thì coi là đủ.
- Cùng số tham chiếu chỉ là cùng giao dịch khi ngày lệch không quá 2 ngày (`isNearInTime`): sổ quỹ dùng lại số phiếu theo năm. Khóa `dedupe_key` dài tối đa 512 ký tự, cắt nội dung chứ không cắt hậu tố `#n` (`dedupeKeyOf`).
- File chỉ có ngày (0 giờ VN) thì số dư cuối tính hết ngày đó (`closingCutoff`). Lần import chỉ cập nhật dòng cũ thì không hoàn tác được, API trả 400 nói rõ.
- `import` trả 409 khi dữ liệu đổi từ lúc kiểm tra (khóa trong `skipKeys` không còn), 400 khi file mẫu có lỗi hoặc không còn dòng nào để ghi.

## 4. Thành phần
- Facade đọc `cashflow-vouchers-management.facade.ts`, facade ghi `-write.facade.ts`.
- Facade import `cashflow-import.facade.ts`. Service: query, detail, analytics, command, import, import-reader, import-preview, import-batch, posting (`getPosting/post/unpost` chia theo `branchIds`, `pessimistic_write`, độc lập link HĐ), export, master, master-balance, source-access, `ManagementVoucherCodeService` (cùng quy tắc mã với backfill).
- Export cho module khác: `ManagementVoucherLinkAdapter` (`adapters/management-voucher-link.adapter.ts`, SQL ở `helpers/management-voucher-link.sql.ts`) đọc/khóa dòng (`FOR UPDATE`), không ghi; `cashflow-links-flow-finance` và `netoff-flow-finance` tự khai báo làm provider. Đặt ở module dữ liệu này (từ 2026-12-18, KINDU-5236) để hai flow không import lẫn nhau; `debts-flow-garage` khóa dòng bằng `helpers/garage-management-link.sql.ts`.

## 5. Kiểm thử
- Jest: `bunx jest src/v2/modules/cashflow-vouchers-management`.
- Smoke (CÓ GHI DB, không chạy production): `test/smoke/cashflow-vouchers-management.smoke.mjs` phần A (đọc), B (tạo tay → import → rollback), C (link HĐ), D (link phiếu garage). Dòng thử bị xóa mềm. Có thêm mục C2b (xuất Excel kèm hóa đơn LINK). Mục B7 kiểm file mẫu, kiểm tra không ghi, hai tệp chồng ngày, nghi trùng, số dư, lịch sử và tải file gốc. Mục B8 kiểm khoảng thiếu: import hở, bù, hoàn tác lô bù (dùng ngày 03–05/12/2026). Lọc và column-options số hóa đơn: A6 báo BỎ QUA khi DB không có dòng tiền gắn hóa đơn, C2c kiểm trên dòng vừa link. B3 theo luật nhóm suy từ mục đích: chỉ chặn mục đích sai chiều thu chi. Kết quả 2026-12-27 trên `erp_demo`: 88/88, bỏ qua 1 (chỉ đọc: 24/24, bỏ qua 1). Dòng B2 tạo tay không tự dọn: xóa mềm theo id in ở cuối.

## 6. Tài khoản gợi ý theo phân loại (2026-12-13)

- List và detail trả `suggestedAccounting` = `{ debit, credit, vat, isFallback } | null`.
- Mã = `CLASSIFICATION:PURPOSE`; chiều `IN` khi `credit_amount > 0`. Không có quy tắc mặc định: chưa phân loại thì `null`.
- Quy tắc chỉ lưu vế đối ứng; vế tiền lấy `accounting_account_id` của `finance_bank_accounts` hoặc `finance_cash_books`.
- Đọc tài khoản NH, sổ quỹ phục vụ tài khoản kế toán qua `CashflowMasterLookupService` (`cashflow-masters-lookup.module.ts`, chỉ cần `DataSource`); đã chuyển sang bảng V2.
- `CashflowMasterService` khi tạo hoặc đổi `accountingAccountId`: tài khoản phải còn hiệu lực trong `chart_of_accounts_management`; tạo hoặc đổi `branchId`: chi nhánh phải còn trong `branches_management`. Đường ghi V1 (`bank-transactions-core`) chưa kiểm.
- Quản lý quy tắc: `/api/v2/cashflow-vouchers-management/account-mappings` (đọc: quyền sao kê hoặc sổ quỹ; ghi: `ACCOUNTING_CONFIGS`).
- Không hạch toán, không cấn trừ. Mọi cấn trừ đi qua `netoff-flow-finance`; `netoff-write-boundary.spec.ts` chặn đường ghi khác trong `src/v2`.

## Cờ có hóa đơn (2026-12-20, KINDU-5375/5376)

- `cashflow_vouchers_management.has_invoice boolean null`: `true` có hóa đơn, `false` không có hóa đơn (không phải "chưa có"), `null` chưa xác định. Nhận ở PATCH nhãn và POST nhập tay (`hasInvoice`), trả ở response.
- Phiếu `null` mà dính tài khoản tách thì bút toán báo `CHILD_ACCOUNT_MISSING` cho tới khi kế toán chọn.

## Trạng thái hóa đơn, Loại sổ và B03 (2026-12-22, KINDU-5930/5931)

- `invoice_status` (`HAS` Có HĐ = Y1, `NONE` Không HĐ = Y0, `PENDING` Chưa có HĐ = Y1, trả trước 331/131, không dùng 335; `null` theo Y vế tiền). `has_invoice` vẫn ghi song song để tương thích. Cấn hết hóa đơn thì tự `HAS`. Stats có `invoiceStatusCount`.
- `finance_bank_accounts.book_type` / `finance_cash_books.book_type`: `FINANCIAL` (Y1, mặc định) | `MANAGEMENT` (Y0). Danh mục lưu TK gốc (`1111`, `11211`…); `assertLinks` đưa TK con về gốc, chặn con sai chi nhánh hoặc sai Y. PATCH danh mục bắt buộc gửi `accountingAccountId`.
- Mục đích là trường duy nhất người dùng chọn: `CASHFLOW_PURPOSE_CATALOG` (`constants/cashflow-attributes.constants.ts`) quyết định nhóm và mã B03 theo chiều. Command tự gán `cashflowClassification`, chặn mục đích sai chiều (400). TAX cũ → `TAX_VAT`; thêm `INTEREST_EXPENSE`, `TAX_CIT`, `TAX_OTHER`, `LENDING`, `DIVIDEND_PAID`.
- B03 nhận `regime?` (trống thì theo hồ sơ công ty, mặc định TT133) và trả `form` `B03-DN` (TT200) hoặc `B03-DNN` (TT133); cùng mã chỉ tiêu (KINDU-5972).
- `GET reports/b03?year=&branchId=` (`CashflowB03ReportService`, `helpers/cashflow-b03.sql.ts`, `helpers/cashflow-b03-report.helper.ts`): chỉ tiêu × 12 tháng, tổng 20/30/40/50, 60 = số dư đầu năm từ `masterBalancesSql`, 70 = 60 + 50 + chưa phân loại; `INTERNAL_TRANSFER` tách dòng riêng.
- Smoke: `test/smoke/cashflow-money-books.smoke.mjs` (CÓ GHI DB, cần `CASHFLOW_BOOKS_SMOKE_WRITE=1`; trả lại dữ liệu cuối bài). 15/15 PASS ngày 2026-12-22 trên `erp_demo`.

## Tổng quan và theo đối tượng (2026-12-26, KINDU-6439)

- `GET overview`, `GET partners`, `GET partners/detail` (`CashflowOverviewController`, đăng ký trước route `:id`). Kỳ nhận qua `PeriodCompareDto`. Chỉ tính nguồn tiền người dùng có quyền.
- Thu chi bỏ `INTERNAL_TRANSFER`; số dư giữ cả chuyển nội bộ, khớp B03 60/70.
- Khóa đối tượng: `id_<uuid>` (đã gắn danh mục), `name_<tên>`, `blank` (không có tên). `GET /?partnerKey=` + `date_from`/`date_to` trả đúng các giao dịch của dòng đó, cũng bỏ chuyển nội bộ.
- Smoke chỉ đọc: `test/smoke/finance-overview-v2.smoke.mjs` (31 kiểm tra).

## Đính kèm (2026-12-27, KINDU-6519)

- `GET|POST :id/attachments`, `GET|DELETE :id/attachments/:fileId…` (`CashflowManagementAttachmentsController`, `CashflowAttachmentsFacade`), owner `CASHFLOW_MANAGEMENT_VOUCHER` của `file-attachments`, tối đa 3 tệp. Không có migration.
- Xem cần quyền đọc, thêm và xóa cần quyền sửa của đúng nguồn (ngân hàng hoặc sổ quỹ) và đúng chi nhánh: `cashflow-management-file-owner.policy.ts`.
- Hoàn tác lô bị chặn khi có dòng còn tệp đính kèm.
- Smoke: `ATTACH_SMOKE_WRITE=1 bun run test:smoke:cashflow-management-attachments` (10 kiểm tra, CÓ GHI DB dev/demo rồi tự dọn).

## Tìm theo số và chat hỏi đáp (2026-12-30, KINDU-6797)

- Ô `search` ngoài các cột chữ còn tìm số tiền và số hóa đơn đã gắn: `helpers/cashflow-number-search.sql.ts`, khai báo ở `searchCondition` của `CashflowManagementQueryService`. Danh sách, tổng, stats và xuất Excel cùng đi qua `createListQuery` nên cùng kết quả. Số tiền so kiểu chứa, từ 3 chữ số; trong ngoặc kép thì đúng bằng. Hóa đơn lấy từ link còn hiệu lực và cấn trừ chưa đảo.
- `applyMultiKeywordMultiFieldFilter` có tham số cuối tùy chọn `extraCondition` (nối OR trong từng từ khóa). Không thêm điều kiện số vào hằng `CASHFLOW_MANAGEMENT_SEARCH`, vì màn hình cấn trừ và liên kết hóa đơn dùng chung hằng này.
- `POST ask` `{ question }` (tối đa 500 ký tự), chỉ đọc, theo rule, không gọi AI. Trả `LINE`, `CHOICES` (tối đa 10, kèm `total`) hoặc `NOT_FOUND`. Quyền: một trong hai quyền đọc sao kê, sổ quỹ; nguồn qua `resolveSourceType`, chi nhánh qua `createScopedQuery`.
- Tách câu hỏi: `helpers/cashflow-question.rules.ts` (ngày, số tiền, dãy số, số hóa đơn, mã, chữ). Các nhóm nối AND, trong nhóm nối OR (`cashflow-question.sql.ts`). Khác ô tìm kiếm: số tiền trong chat so đúng bằng. Từ hỏi mới bị hiểu thành tên thì thêm vào `EDGE_WORDS` hoặc `PHRASES`, kèm test.
- Phần đọc số, ngày, mã đã chuyển sang `src/common/utils/question-terms.util.ts` (KINDU-6872), `cashflow-question.rules.ts` export lại. Nhận `12500000`, `12.500.000`, `12 500 000`, `12500000.00`, `12tr5`, `12 triệu 500 nghìn`.
- Không dùng một tham số cho cả `CAST(:p AS numeric)` và `lower(:p)`: Postgres hiểu là numeric và báo `lower(numeric) does not exist`. Spec so chuỗi SQL không bắt được, nên có `cashflow-question.sql.integration.spec.ts` chạy trên Postgres thật.
- Kết luận: `helpers/cashflow-answer.rules.ts`. Việc đã xảy ra (đã cấn, đã gắn) đứng trước khai báo `invoice_status`.
- `referenceNumber` có thể trùng nên hỏi tiếp một dòng phải gửi `voucherCode`.
