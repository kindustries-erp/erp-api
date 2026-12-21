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
