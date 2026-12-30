---
name: cashflow-vouchers-garage
description: Module phiếu thu chi garage v2 (api/v2/cashflow-vouchers-garage) phần đọc - danh sách (summary Thu/Chi và thu − chi, cột tính cashflowKind/signedAmount), column-options, dashboard, kiểm tra trùng, phân bổ của phiếu, xuất Excel nền, 6 cột QR chuyển khoản, danh bạ đối tượng cashflow_partners_garage (GET partners), đính kèm tối đa 3 tệp (:id/attachments), cấn trừ nhiều phiếu DV (bảng cashflow_voucher_case_splits_garage, GET :id trả caseSplits); kế thừa cashflow-vouchers-core. Đọc trước khi sửa thu chi garage v2. Ghi nằm ở debts-flow-garage.
---

# cashflow-vouchers-garage (src/v2/modules/cashflow-vouchers-garage)

Bảng `cashflow_vouchers_garage` (entity `CashflowVoucherGarage`, kế thừa `BaseCashflowVoucherEntity`). Chi nhánh: header `x-erp-branch-id` (id `branches_management`, decorator `@CurrentBranchId()` ở `@/v2/core/platform/branches`) KHÔNG bắt buộc: không gửi = mọi chi nhánh; gửi thì lọc `branch_id` (helper `applyBranchScope`/`branchWhere`); sai UUID = 400. Đăng ký ở `app.module.ts`.

## 1. Route (đọc, quyền `GARAGE_CASHFLOW:READ`)
`GET /` (list), `GET column-options`, `GET partners` (khai báo trước `:id`), `GET dashboard`, `GET duplicate-check`, `GET :id/allocations`, `GET :id`. Xuất Excel nền (controller riêng `export/excel`): `POST background`, `GET background/history`, `GET background/:jobId/download`, SSE `progress`. Route ghi (POST/PATCH/status/cancel) do `debts-flow-garage` cung cấp trên cùng prefix.

`GET overview?date_from&date_to` (2026-12-30, KINDU-6725): `metrics` là số của kỳ; `sections.months` là 12 tháng `{ month: "YYYY-MM", cashIn, cashOut }` theo `trans_date`, chỉ phiếu `PAID`, kết thúc ở tháng của `date_to` (thiếu thì tháng này), tháng trống bằng 0, luôn trọn tháng. Cùng điều kiện với `metrics` nên cột một tháng bằng thẻ khi lọc trọn tháng đó. Code: `CashflowVoucherGarageInsightService.getMonthlyFlow`; chip tab (`getStats`) không gọi truy vấn này.

## 2. Thành phần
- `GarageVoucherCodeService`: mã `PT|PC-GARA-yymmdd-NNN`, đếm bằng `manager` của transaction. `lockGarageVoucherSeries` khóa dãy phiếu thu, phiếu chi; lệnh khóa công nợ hoặc tạo nhiều phiếu (áp đối chiếu, lập phiếu thu từ chẩn đoán) phải gọi trước tiên (KINDU-6477).
- `CashflowVoucherGarageCommandService` (kế thừa abstract command), `-QueryService`, `-InsightService` (dashboard, kiểm trùng).
- `CashflowVoucherGarageAllocationService` (`GET :id/allocations`): phiếu không có hoặc khác chi nhánh → 404; đọc `debt_allocations_garage` JOIN `debts_garage` (+ mã phiếu DV) bằng SQL `helpers/voucher-allocations.sql.ts`, gồm cả dòng đã đảo (`reversedAt`) và dòng đảo (`reversalOfId`). Cột `date` phải đọc `::text` trong raw SQL, nếu không driver pg đổi thành Date giờ máy chủ và lùi một ngày ở múi +07.
- `CashflowVoucherGarageExportService` + `export/cashflow-workbook.builder.ts`: job nền trên `export-jobs-core`, dùng lại bộ lọc của list (`findForExport` ở `AbstractCashflowVoucherQueryService`, giới hạn dòng). Trạng thái job trong history viết hoa (`COMPLETED`).
- DTO class-validator whitelist (create/update/query), mapper và helper mã.

## 3. Quy tắc
- Hủy = `CANCELLED`, không xóa cứng. Không ghi trực tiếp từ module này khi phiếu ảnh hưởng công nợ: dùng `debts-flow-garage`.
- Test: jest `src/v2/modules/cashflow-vouchers-garage`.
- Smoke (CÓ GHI DB, chỉ DB test): `test/smoke/garage-cashflow-v2.smoke.mjs` - đọc, tạo phiếu thu gắn phiếu DV → phân bổ → sửa số tiền → V1 không thấy phiếu (không mirror) → hủy (công nợ trở lại), luồng trạng thái phiếu chi, xuất Excel. Phiếu thử được hủy (soft). `test/smoke/garage-cashflow-qr.smoke.mjs`: thông tin QR trên phiếu V2 (tạo, sửa, null xóa, chọn tài khoản công ty V2, 400 khi BIN/số TK/tài khoản sai). `test/smoke/garage-v2-standalone.smoke.mjs`: đã thu, còn thu của vụ việc đổi ngay khi ghi và hủy phiếu thu V2; gắn, gỡ hóa đơn V2 (bỏ qua khi DB chưa có hóa đơn V2).
- `summary_keys`: `amount`, `receiptAmount`, `paymentAmount` (Thu/Chi tách theo `voucher_type`, bỏ phiếu `CANCELLED` để khớp dashboard; anh chốt 2026-12-04); `amount` vẫn cộng mọi dòng khớp bộ lọc. `signedAmount` = thu − chi, bỏ phiếu `CANCELLED` (dòng tổng của bảng gộp web, KINDU-3043).
- Cột tính trong `COLUMNS` (SQL cố định): `cashflowKind` (`RECEIPT`/`PAYMENT`/`EXPECTED_RECEIPT`/`EXPECTED_PAYMENT`, dự = `status=EXPECTED`) và `signedAmount` (chi âm) dùng được cho `column_filters`, `column_operators`, `sort`, column-options; xuất Excel dùng chung `createListQuery` nên nhận cùng bộ lọc.
- Thứ tự mặc định (2026-12-30, KINDU-6829): không có `sort` thì `CashflowVoucherGarageQueryService.createListQuery` dùng `statusOrder,-transDate` (phiếu `CANCELLED` xếp cuối, trong từng nhóm ngày mới nhất trước). Có `sort` thì theo đúng cột người dùng chọn. Áp dụng chung cho list, list lọc `caseId` và xuất Excel. `statusOrder` là khóa sắp xếp, không phải cột của bảng. `/cashflow-management` không đổi.

- List nhận `overdueBucket` (`NOT_DUE`, `D1_30`, `D31_90`, `D90_PLUS`) qua tham số rời hoặc `column_filters.overdueBucket` (nhiều giá trị, giá trị lạ bị bỏ), dùng chung `applyGarageOverdueFilter` với v1 (cột trạng thái `status`). Phân trang bằng `pageSize`.
- Mỗi dòng (list, `GET :id`) có `warnings: string[]`: mã `SUSPECT_VOUCHER_*` tính lúc đọc theo mọi phiếu của cùng phiếu DV, dùng chung hàm thuần `cases-garage/rules/case-voucher-warning.rules.ts` (`helpers/cashflow-voucher-garage.warnings.ts`; thêm 2 truy vấn gộp khi trang có phiếu gắn phiếu DV). Không sửa dữ liệu.

## 4. QR chuyển khoản và danh bạ đối tượng (KINDU-3057, 2026-12-04)
- 6 cột `qr_company_account_id`, `qr_bank_bin`, `qr_bank_code`, `qr_account_number`, `qr_account_name`, `qr_transfer_content` (migration `20261204200000`, chép từ `kgara_cashflow_vouchers` cùng id khi V2 còn trống). Chỉ khai báo ở entity garage, không ở entity gốc. Create/Update DTO kế thừa `GarageCashflowQrFieldsDto`; mapper trả `qr*` (rỗng = `null`). Ghi qua `resolveVoucherQrFields` (chọn tài khoản công ty thì server ghi đè ngân hàng/số TK/tên TK); mirror sang V1 ở `legacy-voucher.mapper.ts`.
- Danh bạ `cashflow_partners_garage` (migration `20261204200100`, backfill từ phiếu cũ bằng `helpers/cashflow-partner-key.helper.ts`; file migration chỉ được export class vì runner nạp mọi export). Khóa duy nhất `(name_key, account_number) WHERE is_deleted = false`; `name_key` = tên bỏ dấu, chữ thường (`normalizeVietnamese`, DB không có `unaccent`); `account_number` rỗng `''` khi chỉ có tên. Phiếu thu chỉ ghi tên + bên trả; phiếu chi ghi kèm tài khoản nhận.
- `CashflowPartnerGarageService.upsertFromVoucher` chạy trong transaction của phiếu, bọc SAVEPOINT: lỗi danh bạ không làm hỏng việc lưu phiếu. `ON CONFLICT ... use_count + 1, last_used_at`. Gọi khi tạo phiếu; khi sửa chỉ gọi nếu đổi đối tượng, số TK hoặc BIN.
- `GET partners?search=&limit=` (READ, `limit` 1-20, mặc định 10, `search` tối đa 100 ký tự): khớp `name_key LIKE %key%` hoặc số TK bắt đầu bằng chữ gõ; xếp khớp đầu số TK trước, rồi `use_count`, `last_used_at`. Trả mảng thẳng `CashflowPartnerGarageRow[]`. Danh bạ dùng chung mọi chi nhánh.


## 5. Đính kèm (KINDU-3124, 2026-12-05)
- Controller `cashflow-voucher-attachments.controller.ts`, route `api/v2/cashflow-vouchers-garage/:id/attachments`: `GET` list, `POST` upload (multipart `files`, tối đa 3/lần, `category` HOA_DON|KHAC), `GET :attachmentId/download-url`, `GET :attachmentId/content`, `DELETE :attachmentId` (mềm). READ cho đọc; UPDATE + `AuditLog` (entity `CASHFLOW_VOUCHER_GARAGE_ATTACHMENT`) cho ghi.
- Owner `FileOwnerType.GARAGE_CASHFLOW_VOUCHER`, policy `helpers/cashflow-voucher-file-owner.policy.ts` (đăng ký registry ở `onModuleInit`): phiếu phải tồn tại, chưa xóa; `CANCELLED` không thêm/xóa tệp; `maxFilesPerOwner() = 3`.
- Port `FileOwnerPolicyPort.maxFilesPerOwner?()` (tùy chọn, owner cũ không đổi): `FileAttachmentCommandService.upload` đếm tệp còn hiệu lực + tệp đang tải, vượt thì 400.

## 6. Cấn trừ nhiều phiếu DV (KINDU-3125, 2026-12-05)
- Bảng `cashflow_voucher_case_splits_garage` (migration `20261205090000`, entity `CashflowVoucherCaseSplitGarage`): `voucher_id` FK → phiếu (CASCADE), `case_id` (không FK), `amount` numeric(18,2) > 0, `sort_order`; unique `(voucher_id, case_id) WHERE is_deleted = false`. Không backfill: phiếu cũ không có dòng chia thì cả phiếu cấn vào `case_id`.
- DTO tạo/sửa: `caseSplits?: {caseId, amount}[]` (tối đa `GARAGE_VOUCHER_MAX_CASE_SPLITS = 20`, không trùng `caseId`). Tổng ≤ `amount` và `caseId` (nếu gửi) phải bằng dòng đầu, kiểm ở `helpers/voucher-case-split.rules.ts` (400). Có `caseSplits` thì `case_id` của phiếu = phiếu DV đầu. Sửa: gửi `[]` = bỏ chia (giữ `case_id`); chỉ đổi `caseId` = bỏ chia; giảm số tiền dưới tổng chia = 400.
- `GarageVoucherCaseSplitService` (export cho `debts-flow-garage`): `planCreate`, `planUpdate`, `replace` (xóa mềm rồi ghi lại), `sharesOf(manager, voucher)` (phần tiền theo từng phiếu DV, không chia = cả phiếu vào `caseId`), `caseIdsOf`.
- `GET :id` trả `caseSplits: [{id, caseId, caseCode, licensePlate, amount, revenue, receivableBalance, payableBalance}]` (SQL `helpers/voucher-case-splits.sql.ts`; `revenue` = `total_amount_with_tax`). List không có field này.

## Tra cứu theo số phiếu
- `GET by-code/:code` (quyền đọc, cùng phạm vi chi nhánh). Link drawer trên web dùng số phiếu qua route này.

## Gắn dòng tiền V2 (2026-12-10, KINDU-4043)
- Cột `cashflow_management_id` (FK `cashflow_vouchers_management`); mapper trả `cashflowManagementId` (cột V1 `erpBankTransactionId`/`erpCashVoucherId` vẫn không trả ra API). Lệnh gắn/gỡ nằm ở `debts-flow-garage` (`:id/management-link`).
- Cột `branch_ids` và `partner_id` kế thừa từ lõi; `partner_id` hiện để trống (khách garage nhận diện bằng tài khoản KGara + mã khách).
- Cập nhật 2026-12-11 (KINDU-4134 / KINDU-4135): `CashflowVoucherGarageRow` trả thêm `caseCode` (lấy qua `VOUCHER_WARNING_CASES_SQL` cùng lúc tính warnings, không thêm query); `CashflowVoucherGarageQueryService` hỗ trợ lọc, sắp xếp, `column-options` và `searchColumns` theo `caseCode` (`(SELECT cg.case_code FROM cases_garage cg WHERE cg.id = v.case_id)`).

## Migrate V1 → V2 (KINDU-4961, 2026-12-17)
- Script một lần `src/v2/modules/cashflow-garage/scripts/migrate-garage-v1-to-v2.ts --env=<file> --step=wipe|vouchers|opex|ledger|verify|all`; code ở `cashflow-garage/migration/` (`v1-migration.source|mapper|steps|verify|wipe.ts`). Dry-run mặc định (một transaction rồi ROLLBACK); ghi cần `--apply --confirm=<DB>` ở mọi DB; `pg_dump` trước khi ghi.
- `wipe` xóa cứng bảng tiền V2 garage (giữ `cases_garage`, khách, tiếp nhận, mua hàng, kho; giữ file của phiếu có id V1). `vouchers` chép `kgara_cashflow_vouchers` giữ id, mã, ngày tạo, nguồn `LEGACY`; trạng thái trống = PAID; bên trả theo settlement V1, chưa có thì theo nội dung "BH thanh toán"; `erp_bank_transaction_id` → `cashflow_management_id`; chi nhánh theo vụ việc, không có thì `GARAGE_MIGRATION_BRANCH_CODE` (mặc định `PQ`); ghi danh bạ bằng `PARTNER_UPSERT_SQL`. `opex` chép chi phí nhập tay cùng id (`KGARA_V1`), chi phí từ phiếu chi do `syncOpexFromGarageVoucher` dựng lại. `ledger` chép field ERP vụ việc từ `kgara_cases` rồi `syncCase` mọi vụ việc. `verify` so số phiếu, tiền theo loại/trạng thái và tiền đã trừ nợ từng vụ việc, CSV vào `backups/garage-migration/`; nguyên nhân lệch: `KHONG_THEO_DOI_NO`, `CHIA_KH_BH`, `KHONG_CO_PHAI_TRA`, `THU_DU`, `V2_TRU_THEM/THIEU`.
- Chạy lại không đổi dữ liệu. Phiếu nhập ở V1 sau lần migrate không tự sang V2. Đã chạy `erp_demo` 2026-12-17 (850 phiếu, khớp 100%); staging, production chưa chạy (plan `.agents/plans/garage-v1-to-v2-migration`).


## Phiếu chi gắn đơn mua (2026-12-23, KINDU-6071)

- `procurementOrderId` (tùy chọn, chỉ khi tạo): chỉ phiếu `PAYMENT`, không kèm phiếu dịch vụ, không dùng nội dung tự ghi chi phí vận hành (ví dụ "10. Vật tư tiêu hao") để tránh ghi chi phí hai lần. `partnerName` và `branchId` tự lấy từ đơn. Quy tắc ở `helpers/voucher-order-payment.helper.ts`; số còn phải trả ở skill `garage-procurement-orders`.
- Phiếu `PAID` gắn đơn mua tự sinh bút toán `GARAGE_PAYMENT` chờ duyệt (skill `posting-flow-finance`). Phiếu chi Garage khác chưa tự sinh bút toán.
