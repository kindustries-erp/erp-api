---
name: debts-garage
description: Module công nợ garage v2 (api/v2/cashflow-garage/debts) - phải thu, phải trả gộp theo xe/khách/đối tượng, phải thu thêm theo tháng (groupBy, scope), chi tiết nhóm (cases), analytics và time-horizon, xuất Excel nền; tất cả đọc sổ nợ debts_garage, xây trên debts-core. Đọc trước khi sửa công nợ garage.
---

# debts-garage (api/v2/cashflow-garage/debts)

Vị trí: `src/v2/modules/cashflow-garage`. Quyền `GARAGE_DEBTS:READ`. Chi nhánh: header `x-erp-branch-id` (id `branches_management`, decorator `@CurrentBranchId()` ở `@/v2/core/platform/branches`) KHÔNG bắt buộc: không gửi = mọi chi nhánh; gửi thì lọc `branch_id` của sổ nợ; sai UUID = 400. V1 `/greenway/...` chạy song song, không đổi. Web V2: `/garage-debts-v2` (skill `debts-garage` của erp-web).

## 1. Route (cập nhật 2026-12-04, KINDU-2858)
- `GET customers`, `GET suppliers`: phải thu / phải trả gộp theo `groupBy` = `vehicle` (mặc định, biển số chuẩn hóa) | `customer` (`account_key` + mã khách; cùng mã khác MAIN/OJ là khách khác) | `party` (loại đối tượng + mã). Khoản không gắn được nhóm đứng riêng theo phiếu (`case:<id>`). `scope=outstanding` chỉ lấy nhóm còn nợ (`balance_amount > 0`); không gửi `scope` = tất cả.
- `GET customers/cases`, `GET suppliers/cases` (`groupBy`, `groupKey` bắt buộc): phiếu trong một nhóm (lọc, sắp, phân trang, summaries) + `extraData { group, breakdown }` (gộp theo xe thì tách theo đối tượng, còn lại tách theo xe). Nhóm không có nợ ở chiều đó → 404 (web coi là rỗng).
- `GET customers/column-options`, `suppliers/column-options` nhận cùng `groupBy`, `scope`.
- `GET analytics` (`groupBy` tùy chọn); `GET analytics/time-horizons/:horizon/cases` (whitelist `TIME_HORIZONS`, `groupBy`).
- Thu, chi vượt (2026-12-27, KINDU-4960): `GET api/v2/cashflow-garage/debts/overview` trả thêm `overCollected`, `overPaid`, `supplierExcess` và `…Count` ở `metrics` và `sections.summary`. `GET …/overview/excess/:kind/cases` (`over-collected` | `over-paid` | `supplier-excess`, khác thì 400) trả mỗi dòng một phiếu, chỉ cộng dòng nợ đang vượt, nên tổng bằng số trên thẻ. Code: `DebtsExcessGarageController`, `DebtExcessCasesService`, `helpers/ledger-excess.helper.ts`.
- Công nợ theo tháng (2026-12-30, KINDU-6725): `GET api/v2/cashflow-garage/debts/overview` trả thêm `months[]` `{ month, receivable, payable }`, mỗi chiều có `total`, `paid`, `remaining`, `caseCount`, `remainingBy`. `receivable.remainingBy` gồm `customer`, `insurer`; `payable.remainingBy` gồm `parts` (NCC, `party_key` rỗng), `outsource` (NCC, `party_key` khác rỗng), `commission` (`COMMISSION%`), cộng lại bằng `remaining`; `unclassified` là phần nằm trong `parts` có mã `NCC_CHUA_XAC_DINH`. Gộp theo tháng của `due_base_date` (tháng phát sinh nợ, không phải tháng thu chi), cũ trước mới sau, cộng lại bằng `summary`. Code: `ledgerMonthlyQuery`, `mergeMonthlyDebts` trong `helpers/ledger-analytics.helper.ts`.
- Xuất nền `POST export/:kind` với `kind` = `customers` | `suppliers` | `all` (2 sheet); body `QueryGarageDebtDto` (bộ lọc bảng + `scope`, `groupBy`); `GET export/:kind/history`, `GET export/:kind/:jobId/download`, SSE `export/:kind/progress`. Cột cố định theo chiều và cách gộp ở `export/debt-export.columns.ts`.
- Response list: `{ items, pagination, summaries?, extraData? }`.

## 2. Dữ liệu và quy tắc
- Mọi route đọc sổ nợ `debts_garage` (+ `cases_garage` cho mã phiếu, tên khách, `account_key`), không đọc `kgara_*`. Điều kiện chung: `is_deleted = false`, `status <> 'VOID'`, `excluded = false`, `due_base_date >= GARAGE_DEBT_BASELINE_DATE (2026-07-01)`. "Đã trả" tính bằng `LEDGER_COUNTED_PAID_SQL`.
- Vượt tính theo từng dòng nợ, dòng này không bù dòng kia: `LEDGER_OVERPAID_SQL` (thu dư, chi dư) và `LEDGER_SUPPLIER_EXCESS_SQL` (dòng NCC của phiếu có hoa hồng, không tính vào "Đã trả" và chi dư). Luôn đúng: phát sinh − đã thu/trả + dư = còn nợ. Khoản chi của phiếu không có dòng phải trả thì không vào ba số này. Số khác V1 vì V1 gộp cả phiếu và đọc settlement V1.
- SQL gộp ở `helpers/debt-group.sql.ts` và `helpers/debt-group-ledger.helper.ts`; `groupBy` qua `assertGroupBy` trước khi ghép SQL, `groupKey` truyền tham số. Service: `DebtGroupQueryService` (lớp cha `CustomerDebtQueryService` / `SupplierDebtQueryService`), `DebtGroupDetailService`, `DebtsAnalyticsService` (`helpers/ledger-analytics.helper.ts`), `TimeHorizonCasesService` (`helpers/ledger-horizon.helper.ts`).
- Số tiền trả về là number. Không trả `raw_data`.
- Đối chiếu staging 2026-12-04 (chỉ đọc, `erp_greenway_staging`): bảng Phải thu/Phải trả đủ 3 cách gộp × 2 phạm vi, thẻ Tổng quan và tổng 5 mốc = sổ nợ (phải thu 742.698.650, phải trả 756.105.825); reconcile `MISMATCH 0`.
- Index: migration `1794832200000-GarageDebtsV2Indexes` (3 index).

## 3. Chưa làm
- Ghi settlement đi qua `debts-flow-garage`; V1 vẫn ghi song song và được chiếu sang v2.
- Chạy `resync-garage-payable-costs.ts --with-allocations` trên staging rồi production (mỗi môi trường anh duyệt riêng). Trước đó các vụ tự tách dần khi đồng bộ lại.

## 4. Sổ công nợ (Phase 2, 2026-11-17)
- Service: `GarageDebtOriginService`, `GarageDebtSettlementService` (điểm duy nhất đổi số dư), `GarageDebtLedgerProjector.projectCase(manager, caseId)` (dựng nợ gốc từ vụ việc; bảo hiểm tách INSURER + CUSTOMER; mã `BH_CHUA_XAC_DINH` / `NCC_CHUA_XAC_DINH` khi chưa rõ bên), `DebtLedgerQueryService`, `DebtPartyService`.
- Phiếu dịch vụ V2 (`origin = NATIVE`, 2026-12-15, KINDU-4773): `projectCase` rẽ nhánh theo `origin`. NATIVE đọc `cases_garage` (`helpers/native-case-debt.reader.ts`) và dựng bằng `buildNativeCaseDebtOrigins` (`helpers/native-case-debt-origin.builder.ts`): chỉ khi `COMPLETED`, chưa xóa, không `excludeFromDebt`/`excludeFromReports`, ngày Hoàn thành (giờ VN) ≥ `GARAGE_DEBT_BASELINE_DATE`, có báo giá; INSURER = `insurerReceivableAmount` (mã `BH_CHUA_XAC_DINH`), CUSTOMER = max(0, `customerReceivableAmount` − `kgaraCommissionAmount`); `branch_external_id` NULL, `branch_id` = chi nhánh phiếu. Chỉ phải thu, không backfill. KGARA_SYNC giữ đường `kgara_cases` cũ. Từ 2026-12-30: phần khách hoặc bảo hiểm trả đã sửa đè trên V2 (`overrides.customerReceivableAmount`/`insurerReceivableAmount`) thì nợ phải thu lấy `total_amount_with_tax`, `insurer_receivable_amount` của `cases_garage`; phải trả và điều kiện Hoàn thành vẫn theo KGara.
- `NativeCaseDebtSyncService.syncCase(manager, caseId, actorId)` (cùng transaction với lệnh ghi phiếu DV): đảo phân bổ vào dòng sắp VOID → `projectCase` → áp lại phiếu thu của phiếu DV (gắn `case_id`, dòng chia, phiếu vừa đảo). `cases-garage` gọi qua token `NATIVE_CASE_DEBT_SYNC` (`cases-garage/helpers/native-case-debt.notify.ts`, ModuleRef strict:false): `updateStatus` vào/rời COMPLETED, `update` khi COMPLETED, `softDelete`, sửa dòng khi COMPLETED, đổi `DEBT_KEYS` ở cấu hình. Sửa báo giá/dòng phiếu COMPLETED đã có phân bổ phiếu thu còn hiệu lực = 400 (`assertNativeQuoteEditable`).
- Phải trả theo NCC (2026-12-04, KINDU-2908): khóa dòng nợ `(source_type, source_id, direction, party_type, party_key)` (migration `20261204100000`). Phần NCC của vụ tách bằng `splitCasePayable` (`helpers/payable-split.rule.ts`) theo bút toán lãi gộp: mỗi đối tác có TK 331 (`DoiTacCoCode`, thiếu mã thì `name:<tên>`) một dòng `SUPPLIER` có `party_key` = mã; phần còn lại ở dòng gốc `party_key ''` mã `VAT_TU_KHO` (khi 331 + 152 khớp phần NCC, kể cả vụ chỉ có 152) hoặc `NCC_CHUA_XAC_DINH`. Tổng 331 vượt phần NCC thì không tách. Hoa hồng không tách dòng; một dòng hoa hồng + một người nhận TK 335 thì ghi tên người nhận. Projector void mọi dòng chưa VOID không còn trong kết quả (theo khóa đầy đủ). "Đối tác" 331 của KGara phần lớn là loại chi phí ("Gia công ngoài", "Mua sơn"...), anh chốt giữ nguyên như KGara; gán NCC thật bằng `PATCH ledger/:debtId/party`.
- Gộp theo đối tượng: khóa `party_type|party_code` (+ `|name:<tên>` cho NCC chỉ có tên). Nhãn và `partyNames` dùng `PARTY_DISPLAY_SQL`: mã giữ chỗ (`VAT_TU_KHO`, `*_CHUA_XAC_DINH`) đổi sang chữ đọc được (`PLACEHOLDER_PARTY_NAMES`, `helpers/debt-group.sql.ts`).
- Route mới `api/v2/cashflow-garage/debts/ledger`: `GET ledger`, `GET ledger/:debtId/allocations`, `PATCH ledger/:debtId/party`.
- Từ 2026-11-28 `customers`/`suppliers` luôn đọc từ sổ nợ; đã bỏ cờ `DEBTS_GARAGE_LEDGER_READ`. Từ 2026-12-04 gộp qua `buildDebtGroupQuery` (mục 2), không còn LEFT JOIN `kgara_cases`.
- Ghi (phiếu, phân bổ) ở module `debts-flow-garage`.

### Entity (cũ)
- Entity `DebtGarage` (`debts_garage`) và `DebtAllocationGarage` (`debt_allocations_garage`) ở `entities/`, kế thừa entity base của `debts-core`. Migration `1794900000000-GarageCashflowDebtsV2Tables` đã chạy trên staging 2026-11-17 và trên DB `erp_greenway_production` (đã backfill; 2026-11-27 đối soát `MISMATCH 0` với V1, xem `debts-flow-garage` mục 3). Migration `20261118100100` thêm `branch_id` (nullable, FK `branches_management`) vào `debts_garage`, `debt_allocations_garage`, `cashflow_vouchers_garage`; từ 2026-11-25 là khóa lọc hiện hành (entity base `debts-core`/`cashflow-vouchers-core` có cột `branchId`); nợ gốc lấy `branch_id` từ `cases_garage`, phân bổ theo khoản nợ; migration `20261125140000` backfill `branch_id` theo vụ việc.
- Logic đọc, analytics và time-horizon cũ tính từ `kgara_*` đã xóa ngày 2026-12-16 (KINDU-4924, không còn nơi gọi); khi cần thì lấy lại từ git. Chi tiết sổ nợ: skill `debts-core`.

## Quy tắc "đã thu = RECEIPT-only" và số ròng (cập nhật 2026-11-19)

- Đã thu của phiếu = tổng settlement `RECEIPT` nếu phiếu có ít nhất một RECEIPT; chỉ có `PAYMENT` hoặc không có settlement thì giữ `tien_da_thanh_toan` đã lưu (Kgara báo). Dùng `hasReceiptSettlement` / `computeCaseRemaining` (`kgara-case-remaining.helper.ts`), tham số `hasReceipt`. Không dùng `settlements.length > 0` hay `setInfo !== undefined` để chọn nguồn đã thu.
- Còn phải thu = max(0, số ròng − đã thu). Số ròng của entity đã lưu lấy bằng `resolveStoredNetPayable`, không dùng `extractNetPayableAmount` trên entity (chỉ dùng trên payload Kgara).
- V1 (`kgara-case-list-query`, `kgara-customer-cases-detail`, sheet xuất) và V2 (`cases-garage`: `CaseSettlementSums.hasReceipt`) cùng quy tắc.

## Nợ của phiếu xe ngoài (OJ) (KINDU-2262, 2026-11-28)

- Phiếu OJ chỉ vào sổ nợ khi đã gắn hóa đơn đầu ra còn hiệu lực (skill `garage-cases` mục 5.18). Gỡ link thì dòng nợ chuyển `VOID`; gắn lại thì `upsertOrigin` mở lại dòng cũ và giữ `settled_amount`, dòng mới bắt đầu từ 0.
- Phiếu từng bị loại khi đã có cấn trừ: sau khi mở lại phải đối soát `settled_amount` với `debt_allocations_garage`.

- `KgaraCaseConfigService.updateCaseConfig` (đổi phân loại, đổi cờ loại trừ, ghi chú) gọi cổng sổ nợ ngay sau cổng chiếu V2 (KINDU-2276). Trước đó phải chờ sync KGara hoặc gắn link hóa đơn.

## Định danh khách (2026-11-29, KINDU-2412)

- Khách = **(`account_key`, mã khách)**. MAIN và OJ trùng mã cho khách khác nhau. Gộp theo khách dùng `CUSTOMER_GROUP_BY_SQL` (`helpers/garage-debt-sql.helper.ts`); phiếu không mã đứng riêng. Top đối tác và dòng mốc thời gian trả `accountKey`.
- `debts_garage` không có cột tài khoản: muốn gộp sổ nợ theo `party_code` thì phải nối `kgara_cases` lấy `account_key`.
- Bảng khách/NCC mặc định gộp theo biển số; `groupBy=customer` gộp theo (`account_key`, mã khách) lấy từ `cases_garage`; dòng trả `accountKey` (2026-12-04).

## Chi phí phải trả (2026-11-29, KINDU-2413)

- Phải trả = chi phí V2 (chiết khấu TK521 không phải chi phí). `GarageDebtLedgerProjector` tính bằng `resolveLegacyCaseCost` (`cases-garage/legacy-source/legacy-case-cost.ts`), không đọc thẳng cột đã lưu vì V1 chiếu sổ nợ trước khi chiếu V2. `PAYABLE_EXPRS.cost` (phân tích) đọc `cases_garage.cost`. Không rơi về `kgara_cases.chi_phi`.
- Hoa hồng theo đơn trên sổ nợ (2026-11-30): dòng `PAYABLE` gồm `SUPPLIER`, `COMMISSION_BROKER`, `COMMISSION_ASSESSOR`; tổng ba dòng = số phải trả (HH chung tạm đứng ngoài, chưa có dòng). Chỉ tách khi có bút toán, TK 1543 khớp số trên phiếu, hoa hồng không vượt phải trả, chi phí không sửa đè (`resolveLedgerCommissionLines`); ngược lại cả số ở dòng `SUPPLIER`. Dòng `SUPPLIER` giữ cả khi bằng 0; dòng hoa hồng bằng 0 không tạo. "Đã chi" (`PAYMENT_BY_CASE_JOIN`) = cấn trừ `PAYMENT` + HH môi giới, giám định viên đã trả (`LEGACY_COMMISSION_PAID_SQL`).
- Chi vượt phần NCC (D15, 2026-11-30): phiếu có dòng hoa hồng hiệu lực thì tiền chi thường chỉ tính "đã chi" tới số phải trả của dòng `SUPPLIER` (sau khoản `WITHIN_PAID`); không cấn sang hoa hồng. Bản ghi phân bổ và `settled_amount` giữ nguyên; số tổng "đã chi" dùng `LEDGER_COUNTED_PAID_SQL` (`helpers/garage-debt-sql.helper.ts`), đã áp ở tổng phải trả và đối soát. `PAYMENT_BY_CASE_JOIN` cộng `LEGACY_PAID_ADJUSTMENT_SQL` (có thể âm). Danh sách từng dòng sổ nợ vẫn hiện số phân bổ thật.
- Đồng bộ lại sổ nợ phải trả: `debts-flow-garage/scripts/resync-garage-payable-costs.ts` (dry-run mặc định; chỉ `projectCase`, không chia lại phân bổ).
- Theo code, đồng bộ lãi gộp không gọi cổng sổ nợ: chi phí đổi sau đồng bộ lãi gộp chỉ vào sổ nợ ở lần chiếu vụ việc kế tiếp.

## Gộp theo tháng (2026-12-28, KINDU-6567)

- `groupBy=month` chỉ cho phải thu (`customers`, `customers/cases`, `customers/allocations`, `customers/column-options`, xuất `customers`). Phải trả trả 400 (`assertDirectionGroupBy`); `analytics` và `time-horizons` chỉ nhận `DEBT_SHARED_GROUP_BY`.
- Khóa nhóm `YYYY-MM` từ `d.due_base_date` (ngày hoàn thành phiếu), mặc định xếp tháng cũ trước (`resolveDefaultSort`).
- Xuất `all` kèm `month`: sheet phải thu theo tháng, sheet phải trả theo xe (`exportGroupBy`).

## Tình trạng hóa đơn (2026-12-29, KINDU-6679)

- Dòng nhóm, dòng phiếu và `summaries` có `invoiceRequired`, `invoicedAmount`, `invoiceMissing`; dòng có thêm `invoiceStatus`: `REVIEW`, `NOT_REQUIRED`, `FULL`, `PARTIAL`, `LINKED`, `NONE` (xét theo thứ tự này).
- SQL ở `helpers/debt-invoice-coverage.sql.ts`: tính trên từng khoản nợ rồi mới cộng (hóa đơn dư của khoản này không bù khoản khác); gộp cấn trừ thành một dòng mỗi khoản trước khi nối để không nhân đôi tiền. Lệch tới 1 đồng coi như đủ.
- Cần hóa đơn: khoản khách, bảo hiểm khi phiếu có xuất hóa đơn; khoản `SUPPLIER` có `party_key`. Vật tư kho, hoa hồng không tính. Khoản đã cấn thì luôn tính.
- Không đổi phát sinh, đã trả, còn nợ. Không cộng với công nợ sổ cái (`invoice-debts-finance`).
- Quyền ở `helpers/debt-invoice-access.helper.ts`: thiếu `INVOICES:READ` thì các trường trả `null`, lọc, sắp hoặc lấy tổng theo hóa đơn trả 403. Quyền giới hạn chi nhánh chỉ thấy số khi lọc đúng chi nhánh đó. Excel cùng điều kiện.
