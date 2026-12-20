---
name: posting-flow-finance
description: Điều phối hạch toán V2 - adapter hóa đơn và dòng tiền, sync, duyệt, từ chối, hủy. API /api/v2/posting-flow-finance trên v2/core/flows/posting.
---

# Điều phối hạch toán (API)

- Lõi `src/v2/core/flows/posting/`: hợp đồng, engine thuần, `AbstractPostingFlowService`. Không có bảng.
- Module `src/v2/modules/posting-flow-finance/`: adapter nguồn và controller.
- Mọi lệnh ghi bắt buộc header `Idempotency-Key`, nhận thêm `dryRun?`, `note?` và trả `FlowResult` (`core/flows/base`); lỗi là 400 `{message, issues}`.
- `POST sync {scope: INVOICE|CASHFLOW, dateFrom, dateTo, ids?}`: chạy lại không nhân đôi, tối đa 500 chứng từ; `data` là số đếm.
- `POST approve {ids, acceptStale?}`: `data` là `[{id, ok, entryNo}]`; `POST reject/:id`, `POST cancel/:id` (`note` là lý do, cancel dùng quyền approve): `data` là `{id, status}`.
- Lệnh cả lô chạy một transaction, mỗi chứng từ một savepoint: chứng từ lỗi thành `issues` mức `warning` (mã ở `PostingIssueCode`), chứng từ khác vẫn ghi.
- Nguồn đổi: bút toán chờ duyệt chưa sửa tay thì dựng lại; đã sửa tay hoặc đã ghi sổ thì chỉ đánh dấu `isStale`.
- Thiếu quy tắc vẫn tạo bút toán bằng tài khoản tạm `T000x`; còn tài khoản tạm thì không duyệt được.
- Thêm nguồn mới (kho): viết adapter theo hợp đồng nguồn, đăng ký vào service, không đổi engine.
- Tự hạch toán sau này: gọi `sync` từ sự kiện sau commit hoặc job.
- Nghe `DOCUMENT_CHANGED` trên `FlowEventBus` rồi gọi `refreshQuietly`; module khác phát sự kiện, không gọi thẳng `PostingFlowService`.
- `refresh(scope, ids)`: dựng lại bút toán chờ duyệt khi chứng từ đổi phân loại, chiều hoặc số tiền; không tạo mới, lỗi không làm hỏng lệnh lưu.
- Sổ cũ `erp_journal_entries` không nhận thêm hay sửa bút toán (chốt 2026-12-14); chỉ xem và gỡ. Bút toán mới nằm ở sổ V2 (`posting-flow-finance`). Cửa ghi cũ trả 409 qua `accounting-core/helpers/legacy-posting.helper.ts`; `legacy-posting-boundary.spec.ts` chặn code ghi lại.
- Dòng tiền: `settlements` (hóa đơn đã cấn của dòng) đọc từ sổ cấn trừ V2 `finance_netoff_allocations`, mỗi cặp dòng tiền ↔ hóa đơn một dòng (`CashflowPostingSourceAdapter`). Không đọc bảng cấn trừ V1.

## Chiều chi nhánh và hóa đơn (2026-12-20, KINDU-5375/5376)

- Nguồn mang `invoiceFlag`: hóa đơn luôn 1; phiếu thu chi theo `has_invoice` (`null` giữ `null`). Dòng cấn công nợ vào hóa đơn luôn 1, dòng theo quy tắc lấy cờ của nguồn.
- Sau `splitLinesByBranch`, `JournalDimensionLookupService.resolve` đổi tài khoản gốc đã tách sang con theo `(gốc, chi nhánh, cờ)`. Thiếu con, thiếu chi nhánh hoặc thiếu cờ: giữ tài khoản gốc, thêm cảnh báo `CHILD_ACCOUNT_MISSING`, flow từ chối duyệt.
- Fingerprint chỉ thêm chi nhánh và cờ khi bút toán dính tài khoản tách (`touchesSplitAccount`); chứng từ khác giữ fingerprint cũ. Quy tắc hạch toán vẫn trỏ tài khoản gốc.
