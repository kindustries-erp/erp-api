---
name: debts-garage
description: Module công nợ garage v2 (api/v2/debts-garage) - công nợ phải thu khách hàng, phải trả nhà cung cấp, analytics, time-horizon, export nền. Chỉ đọc, xây trên debts-core và bảng kgara_*. Đọc trước khi sửa công nợ garage.
---

# debts-garage (api/v2/debts-garage)

Vị trí: `src/v2/modules/debts-garage`. Quyền `GARAGE_DEBTS:READ`. Chi nhánh: header `x-erp-branch-id` (id `branches_management`, decorator `@ErpBranchId()` ở `@/v2/core/branches-core`) KHÔNG bắt buộc: không gửi = mọi chi nhánh; gửi thì lọc `branch_id` (helper `applyBranchScope`/`branchWhere`); sai UUID = 400. Truy vấn dựa trên V1 (`kgara_*`) lọc chi nhánh ERP qua `helpers/erp-branch-case.sql.ts` (`EXISTS cases_garage cg WHERE cg.id = kc.id AND cg.branch_id = …`, vì `cases_garage.id = kgara_cases.id`). Xuất Excel (`startForErpBranch`) vẫn cần chi nhánh có liên kết KGara (đổi sang UUID KGara qua `branches_management_external_links`, thiếu = 400) cho tới Phase 5. V1 `/greenway/...` chạy song song, không đổi.

## 1. Route
- `GET customers`, `customers/column-options`: phải thu, gom theo biển số.
- `GET suppliers`, `suppliers/column-options`: phải trả.
- `GET analytics`; `GET analytics/time-horizons/:horizon/cases` (whitelist `TIME_HORIZONS`).
- Export nền (bọc `ExportJobRunner`): `POST export/:kind`, `GET export/:kind/history`, `GET export/:kind/:jobId/download`, SSE `export/:kind/progress`.
- Response list: `{ items, pagination, summaries? , extraData? }`.

## 2. Dữ liệu và quy tắc
- Nguồn: `kgara_cases`, `kgara_case_settlements`, hóa đơn liên kết. Bỏ qua `kgara_payables` / `kgara_receivables` (code cũ).
- Mốc `GARAGE_DEBT_BASELINE_DATE = 2026-07-01`; điều kiện vụ việc hoàn tất và NCC trong `helpers/garage-debt-sql.helper.ts`.
- Phải trả chỉ tính vụ có chi phí > 0 (`PAYABLE_EXPRS.hasPayable = cost > 0`, cập nhật 2026-11-27). Vụ chi phí 0 dù có PAYMENT không vào tổng, danh sách, analytics, horizon; V1 `buildPayableExprs.hasPayableCondition` cùng quy tắc. Lý do: sổ nợ chỉ tạo dòng phải trả khi chi phí > 0, nên V1 = v2 = sổ nợ.
- Số tiền trả về là number (V1 trả chuỗi "0.00"). Không trả `raw_data`.
- Analytics chạy 5 truy vấn song song, kết quả deep-equal V1 trên staging.
- Khác V1: time-horizons trả `{items, pagination, extraData.summary}`; bỏ SQL payable-horizon cũ.
- Index: migration `1794832200000-GarageDebtsV2Indexes` (3 index).

## 3. Chưa làm
Drill-down `customers/:customerCode/cases`, `suppliers/:supplierId/cases`. Ghi settlement mới đi qua `debts-flow-garage`; V1 vẫn ghi song song và được chiếu sang v2.

## 4. Sổ công nợ (Phase 2, 2026-11-17)
- Service: `GarageDebtOriginService`, `GarageDebtSettlementService` (điểm duy nhất đổi số dư), `GarageDebtLedgerProjector.projectCase(manager, caseId)` (dựng nợ gốc từ vụ việc; bảo hiểm tách INSURER + CUSTOMER; mã `BH_CHUA_XAC_DINH` / `NCC_CHUA_XAC_DINH` khi chưa rõ bên), `DebtLedgerQueryService`, `DebtPartyService`.
- Route mới `api/v2/debts-garage/ledger`: `GET ledger`, `GET ledger/:debtId/allocations`, `PATCH ledger/:debtId/party`.
- Từ 2026-11-28 `customers`/`suppliers` luôn đọc từ sổ nợ (`buildCustomerLedgerQuery` / `buildSupplierLedgerQuery` trong `helpers/ledger-read.helper.ts`); đã bỏ cờ `DEBTS_GARAGE_LEDGER_READ` (env cũ còn đặt cũng không tác dụng). Phải trả vẫn LEFT JOIN `kgara_cases` chỉ để lấy mã/tên khách.
- Ghi (phiếu, phân bổ) ở module `debts-flow-garage`.

### Entity (cũ)
- Entity `DebtGarage` (`debts_garage`) và `DebtAllocationGarage` (`debt_allocations_garage`) ở `entities/`, kế thừa entity base của `debts-core`. Migration `1794900000000-GarageCashflowDebtsV2Tables` đã chạy trên staging 2026-11-17 và trên DB `erp_greenway_production` (đã backfill; 2026-11-27 đối soát `MISMATCH 0` với V1, xem `debts-flow-garage` mục 3). Migration `20261118100100` thêm `branch_id` (nullable, FK `branches_management`) vào `debts_garage`, `debt_allocations_garage`, `cashflow_vouchers_garage`; từ 2026-11-25 là khóa lọc hiện hành (entity base `debts-core`/`cashflow-vouchers-core` có cột `branchId`); nợ gốc lấy `branch_id` từ `cases_garage`, phân bổ theo khoản nợ; migration `20261125140000` backfill `branch_id` theo vụ việc.
- Logic đọc cũ tính từ `kgara_*` giữ ở `helpers/legacy-kgara-debt-read.helper.ts` (`buildLegacyCustomerDebtQuery` / `buildLegacySupplierDebtQuery`, `@deprecated`, có spec). Không nơi nào gọi; quay về khi sổ nợ có sự cố bằng cách đổi lời gọi trong hai service, giữ nguyên tham số. Bằng chứng trước khi bỏ cờ: đối soát production và staging `MISMATCH 0`, so 2 trang khi cờ tắt và bật khớp 100% (Story KINDU-2200). Chi tiết: skill `debts-core`.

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
- Bảng khách/NCC gộp theo **biển số**, chưa trả `accountKey` (2026-11-29, `erp_greenway_staging`: không biển số nào có ở cả hai tài khoản).

## Chi phí phải trả (2026-11-29, KINDU-2413)

- Phải trả = chi phí V2 (chiết khấu TK521 không phải chi phí). `GarageDebtLedgerProjector` tính bằng `resolveLegacyCaseCost` (`cases-garage/legacy-source/legacy-case-cost.ts`), không đọc thẳng cột đã lưu vì V1 chiếu sổ nợ trước khi chiếu V2. `PAYABLE_EXPRS.cost` (phân tích) đọc `cases_garage.cost`. Không rơi về `kgara_cases.chi_phi`.
- Hoa hồng theo đơn trên sổ nợ (2026-11-30): dòng `PAYABLE` gồm `SUPPLIER`, `COMMISSION_BROKER`, `COMMISSION_ASSESSOR`; tổng ba dòng = số phải trả (HH chung tạm đứng ngoài, chưa có dòng). Chỉ tách khi có bút toán, TK 1543 khớp số trên phiếu, hoa hồng không vượt phải trả, chi phí không sửa đè (`resolveLedgerCommissionLines`); ngược lại cả số ở dòng `SUPPLIER`. Dòng `SUPPLIER` giữ cả khi bằng 0; dòng hoa hồng bằng 0 không tạo. "Đã chi" (`PAYMENT_BY_CASE_JOIN`) = cấn trừ `PAYMENT` + HH môi giới, giám định viên đã trả (`LEGACY_COMMISSION_PAID_SQL`).
- Chi vượt phần NCC (D15, 2026-11-30): phiếu có dòng hoa hồng hiệu lực thì tiền chi thường chỉ tính "đã chi" tới số phải trả của dòng `SUPPLIER` (sau khoản `WITHIN_PAID`); không cấn sang hoa hồng. Bản ghi phân bổ và `settled_amount` giữ nguyên; số tổng "đã chi" dùng `LEDGER_COUNTED_PAID_SQL` (`helpers/garage-debt-sql.helper.ts`), đã áp ở tổng phải trả và đối soát. `PAYMENT_BY_CASE_JOIN` cộng `LEGACY_PAID_ADJUSTMENT_SQL` (có thể âm). Danh sách từng dòng sổ nợ vẫn hiện số phân bổ thật.
- Đồng bộ lại sổ nợ phải trả: `debts-flow-garage/scripts/resync-garage-payable-costs.ts` (dry-run mặc định; chỉ `projectCase`, không chia lại phân bổ).
- Theo code, đồng bộ lãi gộp không gọi cổng sổ nợ: chi phí đổi sau đồng bộ lãi gộp chỉ vào sổ nợ ở lần chiếu vụ việc kế tiếp.

