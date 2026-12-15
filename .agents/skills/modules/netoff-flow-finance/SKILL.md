---
name: netoff-flow-finance
description: Cấn trừ dòng tiền V2 ↔ hóa đơn (api/v2/netoff-flow-finance) trên lõi netoff-flow-core - sổ riêng finance_netoff_allocations, soi hai chiều erp_invoice_voucher_netoff, và file Excel đối chiếu (tải, upload, xác nhận, áp, lịch sử, hoàn tác). Đọc trước khi sửa cấn trừ V2 hoặc cắm thêm loại đích (phiếu garage, công nợ).
---

# netoff-flow-finance (src/v2/modules/netoff-flow-finance)

Lõi: `src/v2/core/netoff-flow-core`, `src/v2/core/reconciliation-file-core`. Plan: `.agents/plans/netoff-flow-v2`.

## 1. Lõi cấn trừ
- `AbstractNetoffFlowService.execute({lines, reversalIds}, meta)`: một transaction, khóa dòng V2 → `erp_bank_transactions` → hóa đơn theo id; kéo cặp V1 liên quan vào sổ; đảo; kiểm; ghi; soi sang V1. Sự kiện phát sau commit.
- `preview` chạy đúng đường ghi rồi rollback. `refresh`/`refreshWithin` đồng bộ V1 trước khi đọc. `executeWithin` dùng khi nằm trong transaction lớn hơn.
- Cổng: `NetoffSourcePort`, `NetoffTargetPort{targetType, pool, allOrNothing, lock}`, `NetoffLedgerPort`, `NetoffBridgePort`. Thêm loại đích = viết adapter rồi khai trong `targets`, không sửa lõi.
- Hạn mức tách theo `pool`: cấn đủ hóa đơn vẫn gắn được phiếu garage.
- Số dòng mỗi lệnh: cấn tay tối đa 500; lô đối chiếu tối đa 10.000 (`MAX_NETOFF_BATCH_LINES`, truyền qua `meta.maxLines`). Sổ lưu theo `chunk: 500`. Lô không chia nhỏ, vẫn một transaction. Thời gian áp/hoàn tác 660 dòng trên `erp_demo` đo được 1,7s đến 120s, chưa rõ nguyên nhân chênh lệch.

## 2. Sổ và V1
- `finance_netoff_allocations` không sửa, không xóa: đổi số = đảo rồi ghi mới. `origin` NATIVE/LEGACY, `batch_id` của lô đối chiếu.
- Chạm V1 chỉ trong `legacy/legacy-netoff-bridge.adapter.ts`. V1 là chuẩn với phần V1 đã ghi sau lần soi cuối.
- Migrate dần: `bun scripts/reconcile-netoff-ledger.ts [--from= --to=] [--apply --confirm=<db>]`, mặc định dry-run.

## 3. Route và quyền
- `GET sources/:id`, `GET sources/:id/suggestions`, `POST preview`, `POST allocations` (header `Idempotency-Key`, tối đa 80 ký tự), `POST allocations/:id/reverse`.
- `GET sources/:id/partner`: đối tượng của dòng, hóa đơn mở cũ trước (tối đa 200, tổng và số lượng tính trên toàn bộ), đề xuất rải số còn lại (`allocateOldestFirst` của lõi), tiền chưa phân bổ theo MST (`null` khi không có MST), `otherPartnerCodes` là HĐ đã cấn với dòng nhưng thuộc đối tượng khác. Tiền thu khớp HĐ bán, tiền chi khớp HĐ mua; khớp MST, không có MST thì theo tên.
- `GET targets/:targetId/allocations` (tab Cấn trừ của hóa đơn V2): làm mới V1 → sổ cho các dòng liên quan rồi trả phân bổ còn hiệu lực kèm `canReverse`; tiền của dòng ngoài quyền hoặc ngoài chi nhánh chỉ cộng vào `extraData.hiddenAmount`. Cấn từ hóa đơn dùng chung `POST allocations` (nhiều dòng tiền, một hóa đơn), đảo dùng `POST allocations/:id/reverse`.
- `targets/:targetId/allocations` còn trả `extraData` của hóa đơn (`code, direction, total, used, remaining, blockedReason`) và `sourceRemaining` từng dòng.
- `GET targets/:targetId/suggestions?search&limit` (tab Cấn trừ & liên kết của hóa đơn): dòng tiền đúng chiều, còn dư, nguồn được sửa, đúng chi nhánh. Không gõ từ khóa thì chỉ lấy dòng trong khoảng -30/+365 ngày so với ngày HĐ và cùng đối tác, lệch tiền ≤ 5% hoặc số HĐ nằm trong diễn giải; gõ thì tìm theo `helpers/cashflow-search.sql.ts` của `cashflow-vouchers-management`.
- `GET sources/:id/history`: mọi phân bổ kể cả đã đảo, người làm (tên, thiếu tên thì email), lý do, file đối chiếu.
- "Để trên đối tượng" không có đường ghi riêng: chỉ cần dòng tiền đã gắn đối tượng và không cấn, số đó tự vào "chưa phân bổ" của trang công nợ. Nợ không có hóa đơn (số dư đầu kỳ) chưa hỗ trợ.
- Đổi `partnerId` của dòng (sửa nhãn hoặc áp/hoàn tác file đối chiếu) không tạo hay sửa bút toán sổ cũ.
- `POST reconciliation/export|preview` (preview nhận multipart `file`), `POST reconciliation/:id/apply|revert` (`dryRun`), `GET reconciliation/history|:id|:id/file`.
- Tìm hóa đơn ứng viên (`search` của gợi ý): `v2/core/invoices-core/helpers/invoice-search.sql.ts`, dùng chung với mục liên kết: số HĐ, ký hiệu, đối tác, MST, diễn giải, số tiền (kèm số còn phải cấn); số tiền chỉ so khi từ khóa là số từ 3 chữ số, bỏ `.` `,`.
- Quyền theo nguồn thật BANK/CASH (đọc: READ; ghi: UPDATE) cộng `INVOICES:READ`; ngoài chi nhánh đang chọn trả 404.

## 4. File đối chiếu
- Ảnh chụp và bảng nhãn → id nằm ở `finance_reconciliation_batches` (không tin chữ trong file). Sheet ẩn `_ma_lo` chỉ giữ mã lô.
- So ba chiều: chỉ áp ô người dùng đã đổi; hệ thống đổi đúng ô đó thì `conflict`, mặc định không chọn. Xóa cả dòng trong Excel bị bỏ qua; gỡ cấn = trống ô hóa đơn hoặc nhập 0.
- Áp: số đã đổi sau khi xem trước thì 409. Cấn trừ đi qua lõi, nhãn qua `CashflowManagementCommandService.updateWithin`; một transaction.
- Hoàn tác chỉ trả mục còn đúng giá trị lô đã ghi; mục khác liệt kê trong `skipped`.
- File lưu qua `file-attachments-management`, owner `NETOFF_RECONCILIATION`, không có đường xóa.
- Cột và nhãn: `helpers/reconciliation-columns.ts`, `reconciliation-labels.ts` (spec so khớp chữ với web).

## 5. Lưu ý
- Làm mới bút toán sau cấn trừ sẽ xóa và sinh lại như V1, có thể đè bút toán hạch toán tay của cùng dòng.
- Hóa đơn đã bị cấn vượt từ trước: V2 không tự sửa, chỉ chặn cấn thêm.

## 6. Kiểm tra
- `bunx jest netoff reconciliation`
- Smoke (ghi DB dev): `test/smoke/netoff-flow-finance.smoke.mjs`, `test/smoke/netoff-reconciliation.smoke.mjs` với `NETOFF_SMOKE_WRITE=1`.
