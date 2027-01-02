---
name: operating-expenses-garage
description: Module chi phí vận hành garage v2 (api/v2/operating-expenses-garage), bảng operating_expenses_garage (kỳ năm/tháng, nhóm chi phí OPEX/COGS/COMMISSION/FINANCIAL suy từ category_key, số tiền và OJ, lặp hằng tháng, branch_ids uuid[], nguồn KGARA_V1/NATIVE). Gồm list/column-options/summaries, CRUD xóa mềm, apply-recurring this/this_and_future, xuất Excel nền, dòng sinh từ phiếu chi garage V2. Độc lập với opex V1 từ 2026-12-16. Đọc trước khi sửa opex garage V2.
---

# operating-expenses-garage (api/v2/operating-expenses-garage)

Vị trí: `src/v2/modules/operating-expenses-garage`. Plan: `erp-web/.agents/plans/operating-expenses-garage-v2/implementation_plan.md` (Story KINDU-2819). V1 tương ứng: `../garage-opex/SKILL.md` (`kgara_operating_expenses`, `/api/v1/greenway/dashboard/opex`).

Từ 2026-12-16 (plan `v2-standalone-garage`, KINDU-4922): V1 và V2 độc lập. Opex nhập ở V1 chỉ nằm ở `kgara_operating_expenses`, nhập ở V2 chỉ nằm ở bảng này; không chiếu, không ghi ngược. Dòng `KGARA_V1` cũ là bản chép trước khi tách, giữ nguyên, sửa ở V2 không ảnh hưởng V1. Dữ liệu V1 sẽ được migrate sang V2 bằng plan riêng.

## Cập nhật 2026-12-26 (KINDU-6404): khấu hao lấy từ sổ tài sản

- Từ kỳ 01/2027 API từ chối `KHAU_HAO` nhập tay; `GET depreciation` trả khấu hao đã chốt của các chi nhánh Garage. Xem skill `fixed-assets-finance`.

## Cập nhật 2027-01-02 (KINDU-7177): nhân sự lấy từ bảng lương

- Từ 02/2027, tháng nào chi nhánh Garage đã chốt lương thì lãi lỗ lấy `NHAN_SU` từ lương (`helpers/garage-payroll.ts`), bỏ dòng nhập tay; API từ chối nhập tay và chuỗi lặp bỏ qua tháng đó. Tháng chưa chốt vẫn dùng số nhập tay.
- Số lấy là phần chi phí Garage chịu, trừ hoa hồng theo tỷ lệ vì lãi lỗ đã có dòng hoa hồng riêng. `GET payroll?from=&to=` trả số theo tháng, quyền `GARAGE` READ.

## 1. Bảng `operating_expenses_garage`
- Entity `OperatingExpenseGarage` kế thừa `CoreSoftDeletableEntity` (`id`, `extra_data`, `created_at`, `updated_at`, `is_deleted`). Migration `20261203090000-create-operating-expenses-garage` (có `down`).
- Cột: `period_year`, `period_month` (smallint), `period_start` (date, ngày 1 của kỳ, dùng lọc và sắp); `category_key`, `category_name`, `cost_group`; `amount`, `oj_amount` numeric(18,2); `note`; `recurrence_type` (`monthly`), `recurrence_until_year/month`, `recurrence_anchor_id`; `source` (`KGARA_V1` | `NATIVE`), `source_cashflow_voucher_id` (không FK sang bảng V1); `branch_ids uuid[]` default `{}`; `created_by`, `updated_by`.
- Index: kỳ, `category_key`, `cost_group`, `recurrence_anchor_id`, `source_cashflow_voucher_id`, GIN `branch_ids`.
- Dòng `KGARA_V1` giữ UUID và `created_at` của dòng V1 đã chép.
- Không có lõi `operating-expenses-core`: opex toàn công ty (`erp_operating_expenses`) giữ riêng, chưa đủ 3 use case để tách lõi.

## 2. Route (route tĩnh khai báo trước `:id`, quyền `ErpResource.GARAGE`)
- `GET /` (READ): `page`, `pageSize`, `search`, `sort` (`-key`), `column_filters`, `column_search`, `column_operators`, `date_ranges`, `summary_keys`, `costGroup`, `periodFrom`/`periodTo` (`YYYY-MM`). Trả `{ items, pagination, summaries }`; `summaries` theo chuẩn chung `{ total, pageSubtotal, cumulative }`, mặc định `amount`, `ojAmount`.
- `GET column-options` (READ), `GET :id` (READ).
- `POST /` (CREATE), `PATCH :id` (UPDATE), `DELETE :id` (DELETE, xóa mềm).
- `POST :id/apply-recurring` (UPDATE): body như update (không có trường kỳ) cộng `scope` = `this` | `this_and_future`; trả `{ updated, created, total, anchorId, item }`.
- Xuất Excel nền (READ), gốc `export/excel`: `POST background` (body = query của list), `GET background/history`, `GET background/:jobId/download`, SSE `progress`. Bọc `v2/core/engines/export-jobs`; 13 cột cố định, tối đa 20.000 dòng, dòng tổng dùng công thức SUM.
- Chi nhánh: header `x-erp-branch-id` (tùy chọn) lọc `:branchId = ANY(branch_ids)` qua `applyBranchIdsFilter`; ghi thì kiểm `assertBranchIdsExist` (cùng cách `employees-management`).
- Audit: `@AuditLog` module `GARAGE_OPEX`; controller đặt `req.beforeSnapshot` cho sửa, xóa, lặp.

## 3. Quy tắc (`rules/`, hàm thuần, viết lại theo V2, không import V1)
- `cost-group.rules.ts`: suy `cost_group` từ `category_key` theo thứ tự COGS → COMMISSION → FINANCIAL (khớp cả chuỗi con `TAI_CHINH`, `LAI_VAY`, theo quy tắc P&L V1) → còn lại OPEX. Lưu ý: bộ lọc nhóm của V1 chỉ khớp `TAI_CHINH`.
- `opex-write.rules.ts`: cấm tạo hoặc chuyển sang/từ `HOA_HONG_SALE`, `HOA_HONG_DV` (do P&L tự tính); dòng có `source_cashflow_voucher_id` chỉ sửa qua Thu chi garage; OJ cùng dấu và |OJ| ≤ |số tiền| (số âm hợp lệ để điều chỉnh giảm; V1 không kiểm).
- `recurrence.rules.ts`: `this` không trải tháng; `this_and_future` trải từ kỳ kế tiếp tới hạn (gồm kỳ hạn), không có hạn thì +12 tháng như V1. Tạo mới có lặp kèm hạn thì trải luôn các kỳ sau.
- Lặp tháng: tháng đã có dòng cùng kỳ + loại + **cùng bộ chi nhánh** thì cập nhật, chưa có thì tạo; bỏ qua dòng từ phiếu chi; chạy trong transaction, khóa `pg_advisory_xact_lock` theo id neo.
- Tiền trong DTO là chuỗi numeric.

## 4. Dòng sinh từ phiếu chi V2
- `helpers/voucher-opex.sync.ts` (`syncOpexFromGarageVoucher`): gọi trong transaction ghi, sửa, đổi trạng thái phiếu của `GarageDebtsFlowService`. Phiếu chi nội dung thuộc `OPEX_ROUTED_PAYMENT_CONTENTS` (`cashflow-garage/rules/cashflow-payment.rules.ts`) ở trạng thái duyệt hoặc đã chi thì upsert một dòng theo `source_cashflow_voucher_id`; hết điều kiện (hủy, đổi nội dung) thì xóa mềm.
- Đã gỡ (2026-12-16): projector V1 → V2, cổng `GARAGE_OPEX_PROJECTOR`, `legacy-opex.reader.ts`, `POST sync`, script `backfill-operating-expenses-garage.ts` (lấy lại từ git khi làm migrate).

## 5. Script và kiểm thử
- Smoke: `bun run test:smoke:opex-garage` (`test/smoke/operating-expenses-garage.smoke.mjs`, `ai-test-admin`, tự dọn dữ liệu): opex V1 không sang V2, phiếu chi V1 không sinh opex V2, phiếu chi V2 sinh dòng chỉ đọc và hủy phiếu thì dòng mất, `POST sync` trả 404.
- Jest: `bunx jest src/v2/modules/operating-expenses-garage src/v2/modules/cashflow-garage --forceExit`.
- Lịch sử: backfill trên `erp_demo` (2026-12-03) chép 143/143 dòng V1 (nguồn của các dòng `KGARA_V1`). Staging và production chưa chạy.

## 6. Ngoài phạm vi hiện tại
Dòng hoa hồng Sale/DV tự tính không còn sang bảng này (V1 vẫn tự sinh ở bảng V1); báo cáo kỳ V2 tự tính hai khoản ở `cases-garage/helpers/period-pnl.helper.ts`. Migrate opex V1 → V2; ẩn menu V1. Web: `erp-web/.agents/skills/modules/operating-expenses-garage/SKILL.md`.
