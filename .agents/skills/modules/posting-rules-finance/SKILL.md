---
name: posting-rules-finance
description: Quy tắc hạch toán V2 (nhiều dòng Nợ Có) cho hóa đơn và dòng tiền. API /api/v2/posting-rules-finance, bảng posting_rules_finance và posting_rule_lines_finance, quyền accounting_configs.
---

# Quy tắc hạch toán (API)

- Module `src/v2/modules/posting-rules-finance/`. Bảng `posting_rules_finance`, `posting_rule_lines_finance`.
- Khóa quy tắc: `scope` (`INVOICE`/`CASHFLOW`), `direction`, `classificationCode`; `*` là quy tắc mặc định.
- `GET coverage`: phân loại (danh mục hóa đơn, `classification:purpose` dòng tiền) chưa có quy tắc đang dùng, kèm số chứng từ và `inactiveRuleId`.
- Dòng: `side` (`DEBIT`/`CREDIT`), `accountSource` (`FIXED`/`MONEY` = tài khoản tiền của chứng từ), `amountBase` (`TOTAL`/`PRE_VAT`/`VAT`).
- Kiểm hợp lệ dòng: `helpers/posting-rule.helper.ts` (`findRuleLinesError`).
- `PostingRuleReaderService` cấp quy tắc và tài khoản mặc định cho engine; `PostingSuggestionBookService` cấp gợi ý tài khoản cho hóa đơn và dòng tiền.
- Tài khoản đang nằm trong dòng quy tắc thì không xóa được ở hệ thống tài khoản.
- Bảng `account_classification_rules` cũ được giữ để rollback, code V2 không còn đọc.

## Tài khoản tách (2026-12-20, KINDU-5375/5376)

- Dòng quy tắc tiếp tục trỏ tài khoản gốc; tài khoản con do luồng hạch toán chọn. `PostingRuleReaderService` trả thêm `splitAccountIds` (tài khoản gốc đã đóng) để flow chặn duyệt khi còn dòng nằm ở gốc.

## Chuyển giữa sổ và mục đích B03 (2026-12-22, KINDU-5930/5931)

- `PostingDefaults.bookTransferId` = TK `1388` (không bắt buộc; thiếu thì không cân sổ). Migration `20261222200000` tạo `138`/`1388` nếu chưa có và bật tách.
- Migration `20261222202000-cashflow-purpose-b03`: đổi rule `OPERATING:TAX` → `OPERATING:TAX_VAT`, seed rule cho `INTEREST_EXPENSE` 635, `TAX_CIT` 3334, `TAX_OTHER` 3338, `LENDING` 1283, `INVESTMENT` 228, `CAPITAL` 4111, `DIVIDEND_PAID` 3388 (chỉ khi TK có trong danh mục).

## Mục đích hóa đơn và Phân loại (2027-01-02, KINDU-7241)

- `InvoicePurposeService` đọc danh mục `INVOICE` kèm tài khoản theo quy tắc scope `INVOICE`: hóa đơn mua lấy vế Nợ trước thuế, hóa đơn bán lấy vế Có. `helpers/invoice-purpose-group.ts` suy Phân loại từ đầu tài khoản, có cả bản SQL để lọc và xếp; đổi cách suy thì sửa cả hai.
- Migration `20270102150000` thêm bốn mục đích bán: `SALE_GOODS`, `SALE_VEHICLE` (5111), `SALE_SERVICE` (5113), `SALE_OTHER_INCOME` (711).
- Route: `GET /api/v2/invoices/purposes`, trường `categoryGroup` ở danh sách và chi tiết hóa đơn.
