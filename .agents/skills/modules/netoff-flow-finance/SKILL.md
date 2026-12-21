---
name: netoff-flow-finance
description: Cấn trừ dòng tiền V2 ↔ hóa đơn (api/v2/netoff-flow-finance) trên lõi netoff-flow-core - sổ riêng finance_netoff_allocations (V2 làm chủ, không còn cầu sang V1), và file Excel đối chiếu (tải, upload, xác nhận, áp, lịch sử, hoàn tác). Đọc trước khi sửa cấn trừ V2 hoặc cắm thêm loại đích (phiếu garage, công nợ).
---

# netoff-flow-finance (src/v2/modules/netoff-flow-finance)

Lõi: `src/v2/core/flows/netoff`, `src/v2/core/engines/reconciliation`. Plan: `.agents/plans/netoff-flow-v2`.

## 1. Lõi cấn trừ
- `AbstractNetoffFlowService` kế thừa `AbstractFlow` (`core/flows/base`). `apply({lines, reversalIds}, meta)` (`netoff.apply`) và `reverse(ids, meta)` (`netoff.reverse`): một transaction, khóa dòng V2 → hóa đơn theo id; đảo; kiểm; ghi. Sự kiện phát sau commit. Không đọc hay ghi bảng V1.
- Trả `FlowResult`: `data {created: [{id, source, target, amount}], reversedIds}`, `balances` (nguồn trước, đích sau, gồm cả chứng từ chỉ bị đảo), `issues` (`rowNumber` là thứ tự dòng trong lệnh, đếm từ 1).
- `meta.dryRun`: đảo và kiểm rồi rollback, không chèn phân bổ mới nên `created` rỗng; lỗi nằm trong `issues`, HTTP 200. Chạy thật có lỗi thì 400 `{message, issues}`; không tìm thấy là 404, đã đảo hoặc khóa dùng cho lệnh khác là 409.
- `applyWithin(context, command, meta, {batchId, maxLines})` dùng khi nằm trong lệnh lớn hơn (`ReconciliationApplyService` cũng kế thừa `AbstractFlow`).
- Khóa dòng trong sổ: `<Idempotency-Key>|<sourceId>|<targetId>`; khóa trên 80 ký tự được băm sha256 cho vừa `varchar(160)`.
- Cổng: `NetoffSourcePort`, `NetoffTargetPort{targetType, pool, allOrNothing, lock}`, `NetoffLedgerPort`. Thêm loại đích = viết adapter rồi khai trong `targets`, không sửa lõi.
- Hạn mức tách theo `pool`: cấn đủ hóa đơn vẫn gắn được phiếu garage.
- Số dòng mỗi lệnh: cấn tay tối đa 500; lô đối chiếu tối đa 10.000 (`MAX_NETOFF_BATCH_LINES`, truyền qua `options.maxLines`). Sổ lưu theo `chunk: 500`. Lô không chia nhỏ, vẫn một transaction. Thời gian áp/hoàn tác 660 dòng trên `erp_demo` đo được 1,7s đến 120s, chưa rõ nguyên nhân chênh lệch.

## 2. Sổ
- `finance_netoff_allocations` không sửa, không xóa: đổi số = đảo rồi ghi mới. `origin` NATIVE/LEGACY, `batch_id` của lô đối chiếu.
- Mọi SQL đọc "đã cấn / còn phải cấn" dùng mảnh chung `helpers/netoff-ledger.sql.ts` (phân bổ còn hiệu lực: `reversed_at IS NULL AND reversal_of_id IS NULL`). Spec `v2-legacy-tables-boundary.spec.ts` cấm code V2 (ngoài `scripts/`) nhắc `erp_invoice_voucher_netoff`, `erp_bank_transactions`, `erp_bank_transaction_id`, `erp_cash_voucher_id`.
- V1 bị đóng băng: các route ghi cấn trừ và nhập sao kê V1 trả 409 (`accounting-core/helpers/legacy-netoff.helper.ts`, spec `legacy-netoff-boundary.spec.ts`).
- Số cấn V1 đã được chốt vào sổ V2 một lần (demo, greenway-production, 2026-12-15); cầu V1 và script reconcile đã xóa. Staging và klotus chưa chốt: V1-only pair ở các DB đó sẽ không có trong sổ V2.

## 3. Route và quyền
- `GET sources/:id`, `GET sources/:id/suggestions`, `POST allocations` (`dryRun: true` để xem trước, không còn `/preview`), `POST allocations/:id/reverse` (body `{dryRun?, note?}`, `note` là lý do). Cả hai bắt buộc header `Idempotency-Key`, tối đa 100 ký tự.
- `GET sources/:id/partner`: đối tượng của dòng, hóa đơn mở cũ trước (tối đa 200, tổng và số lượng tính trên toàn bộ), đề xuất rải số còn lại (`allocateOldestFirst` của lõi), tiền chưa phân bổ theo MST (`null` khi không có MST), `otherPartnerCodes` là HĐ đã cấn với dòng nhưng thuộc đối tượng khác. Tiền thu khớp HĐ bán, tiền chi khớp HĐ mua; khớp MST, không có MST thì theo tên.
- `GET targets/:targetId/allocations` (tab Cấn trừ của hóa đơn V2): trả phân bổ còn hiệu lực kèm `source: {type: BANK|CASH, id, code}` và `canReverse`; tiền của dòng ngoài quyền hoặc ngoài chi nhánh chỉ cộng vào `extraData.hiddenAmount`. Cấn từ hóa đơn dùng chung `POST allocations` (nhiều dòng tiền, một hóa đơn), đảo dùng `POST allocations/:id/reverse`.
- `targets/:targetId/allocations` còn trả `extraData` của hóa đơn (`code, direction, total, used, remaining, blockedReason`) và `sourceRemaining` từng dòng.
- `GET targets/:targetId/suggestions?search&limit` (tab Cấn trừ & liên kết của hóa đơn): dòng tiền đúng chiều, còn dư, nguồn được sửa, đúng chi nhánh. Không gõ từ khóa thì chỉ lấy dòng trong khoảng -30/+365 ngày so với ngày HĐ và cùng đối tác, lệch tiền ≤ 5% hoặc số HĐ nằm trong diễn giải; gõ thì tìm theo `helpers/cashflow-search.sql.ts` của `cashflow-vouchers-management`.
- `GET sources/:id/history`: mọi phân bổ kể cả đã đảo, người làm (tên, thiếu tên thì email), lý do, file đối chiếu.
- "Để trên đối tượng" không có đường ghi riêng: chỉ cần dòng tiền đã gắn đối tượng và không cấn, số đó tự vào "chưa phân bổ" của trang công nợ. Nợ không có hóa đơn (số dư đầu kỳ) chưa hỗ trợ.
- Đổi `partnerId` của dòng (sửa nhãn hoặc áp/hoàn tác file đối chiếu) không tạo hay sửa bút toán sổ cũ.
- `POST reconciliation/export|preview` (preview nhận multipart `file`), `POST reconciliation/:id/apply|revert` (`dryRun`), `GET reconciliation/history|:id|:id/file`.
- Tìm hóa đơn ứng viên (`search` của gợi ý): `v2/core/data/invoices/helpers/invoice-search.sql.ts`, dùng chung với mục liên kết: số HĐ, ký hiệu, đối tác, MST, diễn giải, số tiền (kèm số còn phải cấn); số tiền chỉ so khi từ khóa là số từ 3 chữ số, bỏ `.` `,`.
- Dòng tiền bị chặn cấn: đã xóa, chưa phát sinh/đã hủy, hoặc là khoản vay vốn (`isBankLoanCounterparty`).
- Quyền theo nguồn thật BANK/CASH (đọc: READ; ghi: UPDATE) cộng `INVOICES:READ`; ngoài chi nhánh đang chọn trả 404.

## 4. File đối chiếu
- Ảnh chụp và bảng nhãn → id nằm ở `finance_reconciliation_batches` (không tin chữ trong file). Sheet ẩn `_ma_lo` chỉ giữ mã lô.
- So ba chiều: chỉ áp ô người dùng đã đổi; hệ thống đổi đúng ô đó thì `conflict`, mặc định không chọn. Xóa cả dòng trong Excel bị bỏ qua; gỡ cấn = trống ô hóa đơn hoặc nhập 0.
- Áp: số đã đổi sau khi xem trước thì 409. Cấn trừ đi qua lõi, nhãn qua `CashflowManagementCommandService.updateWithin`; một transaction.
- Hoàn tác chỉ trả mục còn đúng giá trị lô đã ghi; mục khác liệt kê trong `skipped`.
- File lưu qua `file-attachments-management`, owner `NETOFF_RECONCILIATION`, không có đường xóa.
- Cột và nhãn: `helpers/reconciliation-columns.ts`, `reconciliation-labels.ts` (spec so khớp chữ với web).

## 5. Lưu ý
- Sau cấn trừ và sau khi áp hoặc hoàn tác file đối chiếu: phát `DOCUMENT_CHANGED` (`CASHFLOW`) trên `FlowEventBus`; `posting-flow-finance` nghe và dựng lại bút toán chờ duyệt. Bút toán sửa tay hoặc đã ghi sổ chỉ bị đánh dấu lệch nguồn. Không import `posting-flow-finance`.
- Hóa đơn đã bị cấn vượt từ trước: V2 không tự sửa, chỉ chặn cấn thêm.

## 5b. Bảng hóa đơn V2 riêng (2026-12-16)
- Hóa đơn nằm ở `finance_invoices`, `finance_invoice_items`, `finance_invoice_adjustments` (migration `20261216100000`), bắt đầu trống; hóa đơn V1 sang V2 bằng `scripts/migrate-v1-invoices-to-finance.ts` (giữ id). Từ plan `invoice-gdt-sync-v2`, đồng bộ GDT ghi V2 rồi mirror về V1 (skill `einvoice-sync-finance`). `cashflow_invoice_links.invoice_id` có FK `NOT VALID` tới `finance_invoices`.
- Số còn phải cấn của hóa đơn lấy từ `invoice-effective-amount.sql.ts` (skill `erp-invoice`, mục "Giá trị sau điều chỉnh"). HĐ điều chỉnh đã ghép bị chặn và dẫn về HĐ gốc; HĐ bị thay thế dẫn về HĐ thay thế. Chuyển tiền sang HĐ thay thế là một lệnh `POST allocations` có `reversalIds` (khoản ở HĐ cũ) cùng `lines` (HĐ mới); phần vượt trở về dòng tiền.
- Gán chi nhánh sau cấn đi qua `NetoffInvoiceBranchService`; "chưa phân bổ theo mã số thuế" đọc `cashflow_vouchers_management` (`helpers/netoff-unallocated.sql.ts`). Không import `@/erp-invoices-core`.
- Spec `v2-legacy-tables-boundary.spec.ts` chặn 9 bảng V1 và 2 module V1 (trừ `cases-garage/legacy-source`).

## 6. Kiểm tra
- `bunx jest netoff reconciliation`
- Smoke (ghi DB dev): `test/smoke/netoff-flow-finance.smoke.mjs`, `test/smoke/netoff-reconciliation.smoke.mjs` với `NETOFF_SMOKE_WRITE=1`.
