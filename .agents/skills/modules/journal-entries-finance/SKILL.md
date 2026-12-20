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
