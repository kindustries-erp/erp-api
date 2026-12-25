---
name: journal-entries-finance
description: Nhật ký chung V2 (sổ riêng, không dùng erp_journal_entries). API /api/v2/journal-entries-finance, bảng journal_entries_finance và journal_entry_lines_finance, quyền journal_entries.
---

# Nhật ký chung V2 (API)

- Module `src/v2/modules/journal-entries-finance/`.
- Mọi bút toán vào sổ ở `PENDING`; chỉ duyệt mới thành `POSTED`. Còn lại: `REJECTED`, `CANCELLED`.
- `entryNo` (`NKC-yyyymmdd-NNNN`) cấp lúc duyệt. Mỗi chứng từ chỉ một bút toán còn sống (`PENDING` hoặc `POSTED`).
- Chỉ sửa, xóa được bút toán `PENDING`. Sửa tay đặt `manuallyEdited`, lần `sync` sau không ghi đè.
- Trạng thái ghi sổ cho màn chứng từ: `helpers/journal-status.sql.ts` (`journalStatusSql`).
- `journal-write-boundary.spec.ts`: module mới không đụng sổ V1, chỉ module này ghi bảng sổ.

## Cờ hóa đơn trên dòng bút toán (2026-12-20, KINDU-5375/5376)

- `journal_entry_lines_finance.invoice_flag smallint null`. Response dòng có `invoiceFlag`; cảnh báo mới `CHILD_ACCOUNT_MISSING`.
- `JournalEntryCommandService` gọi `JournalDimensionLookupService` ở mọi chỗ ghi dòng. Sửa tay: từ chối tài khoản `isPostable=false`; chọn tài khoản con thì `branchId` và `invoiceFlag` của dòng được căn theo con (`alignManual`).

## Ghim chiều vế tiền và chuyển giữa sổ (2026-12-22, KINDU-5930)

- `pinLineDimensions`, `booksOf`, `withoutBookTransfers` trong `helpers/journal-entry.helper.ts`; gọi ở cả 3 đường ghi của `journal-entry-command.service.ts`. Dòng chuyển sổ có diễn giải "Chuyển giữa sổ" do hệ thống sinh.
- Bút toán tay không gắn chứng từ: `JournalEntryCommandService.createManual({entryDate, description, lines, extraData?})` tạo `sourceType`/`origin` `MANUAL`, `sourceId` null, `PENDING`; dòng qua `cleanLines` (cân Nợ/Có, TK tồn tại). Dùng cho số dư đầu kỳ (`financial-statements-finance`, `POST opening-balances`).

## Mỗi bút toán chỉ thuộc một sổ (2026-12-25, KINDU-6226)

- `journal_entries_finance.invoice_flag smallint null` là sổ của bút toán (1 có hóa đơn, 0 không hóa đơn, null chưa rõ hoặc bút toán cũ còn trộn). Migration `20261225090000-add-journal-entry-book.ts` điền cờ cho bút toán có mọi dòng cùng một cờ. Unique còn sống tách hai: `UQ_journal_entries_finance_live_source` (nguồn, khi sổ null) và `UQ_journal_entries_finance_live_book` (nguồn, sổ).
- Chứng từ có dòng ở hai sổ sinh hai bút toán cặp, mỗi cái tự cân nhờ dòng 1388 "Chuyển giữa sổ". Duyệt, từ chối, hủy, xóa áp cho cả cặp (KINDU-6337, xem cuối file). `partitionDraft` (`helpers/journal-entry.helper.ts`) chạy `booksOf` rồi `splitByBook` của core; nguồn không khai TK chuyển sổ mà dòng trộn thì dùng `defaults.bookTransferId`. Từng sổ không tự cân hoặc còn dòng chưa rõ cờ thì giữ một bút toán sổ null.
- Cổng ghi (`JournalEntryCommandService`) thêm `findLive`, `partition`, `discard`, `liveStatus`; `findLatest` nhận tham số sổ tùy chọn. `unpostSource` gỡ mọi bút toán sống của nguồn; `reallocate` gộp dòng của các bút toán cặp, tính lại rồi ghi mỗi bút toán phần của sổ mình; `postManual` tạo một bút toán cho mỗi sổ và trả id cái đầu.
- Nhập tay và sửa tay: dòng đã rõ cờ phải cùng một sổ và đúng sổ của bút toán (`assertSingleBook`, 400). Các hàm kiểm dòng nhập tay nằm ở `helpers/journal-entry-checks.helper.ts`.
- Response có `invoiceFlag` và `siblings` (bút toán cặp còn sống). `findLiveBySource` trả bản gộp hai sổ cho màn chứng từ (`toSourcePostingResponse`): còn cái chờ duyệt thì trạng thái chung là chờ duyệt. Bảng lọc được theo cột `invoiceFlag`.
- Nơi khác cần biết chứng từ đã ghi sổ chưa thì gọi `liveStatus` (có cái `POSTED` là `POSTED`), không dùng `findLatest` vì nó chỉ trả một bút toán.
- `reallocate` (đổi chi nhánh): sau khi tính lại mà có dòng rơi vào sổ chưa có bút toán thì không ghi, chỉ đánh dấu lệch nguồn để lượt đồng bộ dựng lại theo sổ (tránh ghi thiếu dòng).

## Đối tượng trên dòng treo (2026-12-25, KINDU-6234)

- `journal-entry-lines.writer.ts` đóng dấu `partner_id` cho dòng 131, 331, 335, 3387 và TK treo chọn ở hồ sơ công ty, để bảng số dư chờ hóa đơn gom được theo đối tượng.

## Bút toán cặp xử lý cùng lúc (2026-12-25, KINDU-6337)

- Thay quyết định cũ "duyệt riêng". Gọi lệnh với id của một bút toán thì bút toán cặp cùng chứng từ ở sổ kia đi theo, xem `posting-flow-finance`.
- `DELETE journal-entries-finance/:id` xóa cả cặp đang chờ. Cặp đã ghi sổ thì 400 (`PAIR_POSTED_MESSAGE`), phải hủy bút toán đã ghi sổ trước.
- `GET :id` trả `siblings[].lines` để màn hình vẽ chữ T của cả hai sổ. Danh sách không trả dòng.
- `journal-entry-command.service.ts` đang ở 499 dòng: thêm việc mới thì đặt vào `helpers/` hoặc service riêng.
