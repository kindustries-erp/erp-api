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
