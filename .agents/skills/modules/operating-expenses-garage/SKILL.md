---
name: operating-expenses-garage
description: Module chi phí vận hành garage v2 (api/v2/operating-expenses-garage), bảng operating_expenses_garage (kỳ năm/tháng, nhóm chi phí OPEX/COGS/COMMISSION/FINANCIAL suy từ category_key, số tiền và OJ, lặp hằng tháng, branch_ids uuid[], nguồn KGARA_V1/NATIVE). Gồm list/column-options/summaries, CRUD xóa mềm, apply-recurring this/this_and_future, POST sync, xuất Excel nền, projector một chiều V1 (kgara_operating_expenses) → V2 qua port GARAGE_OPEX_PROJECTOR và script backfill. Đọc trước khi sửa opex garage V2, projector hoặc hook opex ở kgara-api-core.
---

# operating-expenses-garage (api/v2/operating-expenses-garage)

Vị trí: `src/v2/modules/operating-expenses-garage`. Plan: `erp-web/.agents/plans/operating-expenses-garage-v2/implementation_plan.md` (Story KINDU-2819). V1 tương ứng: `../garage-opex/SKILL.md` (`kgara_operating_expenses`, `/api/v1/greenway/dashboard/opex`).

Giai đoạn hiện tại (chốt 2026-12-03): người dùng vẫn nhập ở V1, V2 nhận bản chiếu một chiều để kiểm thử. Không ghi ngược V2 → V1. Khi chuyển hẳn sang V2 sẽ có plan riêng: tắt projector, ẩn V1, P&L đọc opex V2.

## 1. Bảng `operating_expenses_garage`
- Entity `OperatingExpenseGarage` kế thừa `CoreSoftDeletableEntity` (`id`, `extra_data`, `created_at`, `updated_at`, `is_deleted`). Migration `20261203090000-create-operating-expenses-garage` (có `down`).
- Cột: `period_year`, `period_month` (smallint), `period_start` (date, ngày 1 của kỳ, dùng lọc và sắp); `category_key`, `category_name`, `cost_group`; `amount`, `oj_amount` numeric(18,2); `note`; `recurrence_type` (`monthly`), `recurrence_until_year/month`, `recurrence_anchor_id`; `source` (`KGARA_V1` | `NATIVE`), `source_cashflow_voucher_id` (không FK sang bảng V1); `branch_ids uuid[]` default `{}`; `created_by`, `updated_by`.
- Index: kỳ, `category_key`, `cost_group`, `recurrence_anchor_id`, `source_cashflow_voucher_id`, GIN `branch_ids`.
- Dòng chiếu từ V1 giữ nguyên UUID và `created_at` của V1, nên projector idempotent theo `id`.
- Không có lõi `operating-expenses-core`: opex toàn công ty (`erp_operating_expenses`) giữ riêng, chưa đủ 3 use case để tách lõi.

## 2. Route (route tĩnh khai báo trước `:id`, quyền `ErpResource.GARAGE`)
- `GET /` (READ): `page`, `pageSize`, `search`, `sort` (`-key`), `column_filters`, `column_search`, `column_operators`, `date_ranges`, `summary_keys`, `costGroup`, `periodFrom`/`periodTo` (`YYYY-MM`). Trả `{ items, pagination, summaries }`; `summaries` theo chuẩn chung `{ total, pageSubtotal, cumulative }`, mặc định `amount`, `ojAmount`.
- `GET column-options` (READ), `GET :id` (READ).
- `POST /` (CREATE), `PATCH :id` (UPDATE), `DELETE :id` (DELETE, xóa mềm).
- `POST :id/apply-recurring` (UPDATE): body như update (không có trường kỳ) cộng `scope` = `this` | `this_and_future`; trả `{ updated, created, total, anchorId, item }`.
- `POST sync` (UPDATE, audit `SYNC`): chạy lại projector cho toàn bộ hoặc khoảng `periodFrom`/`periodTo`.
- Xuất Excel nền (READ), gốc `export/excel`: `POST background` (body = query của list), `GET background/history`, `GET background/:jobId/download`, SSE `progress`. Bọc `v2/core/export-jobs-core`; 13 cột cố định, tối đa 20.000 dòng, dòng tổng dùng công thức SUM.
- Chi nhánh: header `x-erp-branch-id` (tùy chọn) lọc `:branchId = ANY(branch_ids)` qua `applyBranchIdsFilter`; ghi thì kiểm `assertBranchIdsExist` (cùng cách `employees-management`).
- Audit: `@AuditLog` module `GARAGE_OPEX`; controller đặt `req.beforeSnapshot` cho sửa, xóa, lặp.

## 3. Quy tắc (`rules/`, hàm thuần, viết lại theo V2, không import V1)
- `cost-group.rules.ts`: suy `cost_group` từ `category_key` theo thứ tự COGS → COMMISSION → FINANCIAL (khớp cả chuỗi con `TAI_CHINH`, `LAI_VAY`, theo quy tắc P&L V1) → còn lại OPEX. Lưu ý: bộ lọc nhóm của V1 chỉ khớp `TAI_CHINH`.
- `opex-write.rules.ts`: cấm tạo hoặc chuyển sang/từ `HOA_HONG_SALE`, `HOA_HONG_DV` (do P&L tự tính); dòng có `source_cashflow_voucher_id` chỉ sửa qua Thu chi garage; OJ cùng dấu và |OJ| ≤ |số tiền| (số âm hợp lệ để điều chỉnh giảm; V1 không kiểm). Projector không áp các khóa này.
- `recurrence.rules.ts`: `this` không trải tháng; `this_and_future` trải từ kỳ kế tiếp tới hạn (gồm kỳ hạn), không có hạn thì +12 tháng như V1. Tạo mới có lặp kèm hạn thì trải luôn các kỳ sau.
- Lặp tháng: tháng đã có dòng cùng kỳ + loại + **cùng bộ chi nhánh** thì cập nhật, chưa có thì tạo; bỏ qua dòng từ phiếu chi; chạy trong transaction, khóa `pg_advisory_xact_lock` theo id neo.
- Tiền trong DTO là chuỗi numeric.

## 4. Projector V1 → V2
- `legacy-source/legacy-opex.reader.ts` là cửa duy nhất đọc `kgara_operating_expenses`.
- `OperatingExpenseGarageProjectorService`: `projectIds`, `projectByVoucher`, `removeIds`, `syncAll(range)`. Upsert theo id, `source = KGARA_V1`; V1 mất dòng thì xóa mềm; giữ `branch_ids`/`extra_data` đã có ở V2, chưa có thì `[PQ]`; không đụng dòng `NATIVE`.
- Port `kgara-api-core/hub/opex-projector.port.ts` (`GARAGE_OPEX_PROJECTOR`, `notifyOpexProjector`, gọi sau commit, lỗi chỉ log; module V2 cung cấp bằng `useExisting`). Hook ở:
  - `garage-opex.service.ts`: create, update, applyRecurring (gom id), delete → `removeIds`.
  - `garage-cashflow-transaction.service.ts` (tạo, sửa, xóa → `projectByVoucher`), `garage-cashflow-settle.handler.ts` (chỉ nhánh tự mở transaction).
  - `garage-pnl-commission.handler.ts` và nhánh dự phòng của `garage-pnl.service.ts` (`projectIds`).
  - Phiếu V2: `GarageDebtsFlowEventsService.publish` (sự kiện `GARAGE_VOUCHER_CHANGED`, đã chạy sau commit).
- Writer không có hook (script, SQL tay): bù bằng `POST sync` hoặc script backfill.
- Gỡ provider `GARAGE_OPEX_PROJECTOR` thì V1 chạy như cũ.

## 5. Script và kiểm thử
- Backfill/đối soát: `scripts/backfill-operating-expenses-garage.ts` (env tường minh theo `load-script-env`; dry-run mặc định chỉ đối soát số dòng, tổng `amount`, tổng `oj_amount` theo tháng; `--apply`; DB production cần `--confirm=<db>`; `--from`/`--to` `YYYY-MM`). Chạy bằng `TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register`. File nằm trong whitelist `.gitignore` của `scripts/`.
- Smoke: `bun run test:smoke:opex-garage` (`test/smoke/operating-expenses-garage.smoke.mjs`, `ai-test-admin`, tự dọn dữ liệu).
- Jest: `bunx jest src/v2/modules/operating-expenses-garage src/kgara-api-core src/v2/modules/debts-flow-garage --forceExit`.
- Đã chạy trên `erp_demo` (2026-12-03): backfill 143/143 dòng, 0/29 tháng lệch; nhóm OPEX 49, COMMISSION 76, FINANCIAL 15, COGS 3. Staging và production chưa chạy.

## 6. Ngoài phạm vi hiện tại
Dòng hoa hồng tự tính vẫn do P&L V1 sinh (chuyển ở bước P&L V2); P&L V2; ghi ngược V2 → V1; ẩn menu V1. Web: `erp-web/.agents/skills/modules/operating-expenses-garage/SKILL.md`.
