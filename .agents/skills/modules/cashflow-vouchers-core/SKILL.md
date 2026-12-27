---
name: cashflow-vouchers-core
description: Lõi phiếu thu chi dùng chung v2 (src/v2/core/data/cashflow-vouchers) - entity base BaseCashflowVoucherEntity đa ngành (branch_id + branch_ids, partner_id), lệnh/truy vấn abstract, helper lọc đa chi nhánh. Đọc trước khi dựng module thu chi (cashflow-vouchers-garage, cashflow-vouchers-management) hoặc đổi trạng thái phiếu.
---

# cashflow-vouchers-core (lõi đa ngành)

Vị trí: `src/v2/core/data/cashflow-vouchers`. Không phụ thuộc garage; module con kế thừa và đặt tên bảng.

## 1. Thành phần
- `entities/base-cashflow-voucher.entity.ts`: `BaseCashflowVoucherEntity` (abstract, KHÔNG `@Entity`), kế thừa `CoreSoftDeletableEntity` (`id`, `extra_data`, timestamps, `is_deleted`). Kiểu `CashflowVoucherType` (RECEIPT/PAYMENT) và `CashflowVoucherStatus` (EXPECTED/PENDING/APPROVED/PAID/CANCELLED).
- Cột lõi (2026-12-10, KINDU-4040): `branch_id`, `branch_ids uuid[]` (GIN), `partner_id` (FK `business_partners_management`, danh mục của module V2 `business-partners-management`), `voucher_code` (unique), `voucher_type`, `status` (mặc định PENDING), `trans_date`, `amount numeric(18,2)`, `source`, `payment_method`, `partner_name`, `note`, `created_by`.
- Cột riêng garage (`branch_external_id`, `case_id`, `license_plate`, `payment_content`, `payer_type`, `is_auto_*`, `pnl_*`) đã dời xuống `CashflowVoucherGarage`; tên cột DB giữ nguyên. Hai cột id V1 (`erp_bank_transaction_id`, `erp_cash_voucher_id`) đã gỡ (migration `20261215101000`); phiếu chỉ gắn dòng tiền qua `cashflow_management_id`.

## 2. Quy tắc
- Hủy phiếu = `status = CANCELLED` (và đảo phân bổ ở orchestrator), không xóa cứng.
- Phiếu cũ không có `branch_external_id`: backfill suy từ vụ việc; phiếu không gắn vụ việc gán chi nhánh duy nhất hiện có (quyết định 2026-11-17).
- Phiếu thu cũ `payment_status = NULL` → `PAID`.
- Phân bổ vào công nợ đi qua orchestrator và `DebtSettlementPort` của `debts-core`, không ghi trực tiếp ở lõi này.

## 2b. Lệnh và truy vấn (Phase 2)
- `AbstractCashflowVoucherCommandService`: `create`, `updateDraft`, `updateActive`, `lock`, `changeStatus` (khóa `pessimistic_write`). `normalizeBranchColumns`: `branchId = branchIds[0] ?? branchId`, `branchIds` luôn chứa `branchId`. Giá trị mặc định riêng ngành đặt ở hook `protected defaults(input)` của module con (garage: `payerType = 'KH'`); lõi không biết `payerType`.
- **Cấp mã** (2026-12-27, KINDU-6477): `create` gọi `lockSeries` trước khi lấy số hoặc kiểm mã tự gõ, rồi `CashflowVoucherCodePort.next(manager, ...)`. Đếm số phải dùng `manager` của transaction; dùng repository riêng là xin thêm kết nối khi đang giữ một kết nối, 10 người lưu cùng lúc sẽ treo cả API. Thứ tự khóa của mọi luồng: **dãy số, rồi tài khoản hoặc công nợ, rồi dòng tiền** (`lockDocumentSeries` ở `src/common/numbering/document-numbering.ts`).
- `helpers/voucher-branch.helper.ts` (`normalizeBranchColumns`, `applyVoucherBranchScope`, `VOUCHER_BRANCH_BLANK`): lọc theo `branchId` đơn hoặc `branchIds[]` (khớp `branch_id` hoặc phần tử `branch_ids`), hỗ trợ `__BLANK__`.
- Contract: `CreateCashflowVoucherInput` chỉ có trường đa ngành; garage mở rộng bằng `CreateGarageCashflowVoucherInput`. Bảng chuyển trạng thái `CASHFLOW_VOUCHER_TRANSITIONS`: EXPECTED→PENDING/APPROVED/PAID/CANCELLED, PENDING→APPROVED/PAID/CANCELLED, APPROVED→PAID/CANCELLED, PAID→CANCELLED. Cổng sinh mã `CashflowVoucherCodePort`.
- `AbstractCashflowVoucherQueryService`: list phân trang, column-options.
- Trạng thái có thêm `APPROVED` (V1 có giá trị này).

## 3. Module con
- `cashflow_vouchers_garage` (`CashflowVoucherGarage`): đọc ở `cashflow-vouchers-garage`, ghi ở `debts-flow-garage`. Migration `20261210100000-upgrade-cashflow-vouchers-garage-branch-ids` thêm `branch_ids` (backfill `ARRAY[branch_id]`), `partner_id` (FK, chưa điền), `cashflow_management_id` (FK `cashflow_vouchers_management`, `ON DELETE SET NULL`).
- `cashflow_vouchers_management` (`CashflowVoucherManagement`): sao kê NH + sổ quỹ, skill `cashflow-vouchers-management`.
- Plan: `.agents/plans/garage-cashflow-debts-ledger-v2`, `.agents/plans/cashflow-vouchers-management-v2`.
