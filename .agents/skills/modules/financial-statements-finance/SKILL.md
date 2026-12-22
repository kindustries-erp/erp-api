---
name: financial-statements-finance
description: Báo cáo tài chính V2 chỉ đọc từ bút toán V2 - cân đối số phát sinh, B02 (KQKD) và B01 (CĐKT) theo TT200 hoặc TT133, bút toán số dư đầu kỳ. API /api/v2/financial-statements-finance, quyền journal_entries.
---

# Báo cáo tài chính V2 (API)

Module `src/v2/modules/financial-statements-finance/` (KINDU-5961). Không có bảng riêng: đọc `journal_entries_finance` + `journal_entry_lines_finance` + `chart_of_accounts_management`. Chỉ V2, không đọc V1.

## Endpoint (quyền `JOURNAL_ENTRIES`)

| Route | Quyền | Tham số | Trả về |
|---|---|---|---|
| `GET trial-balance` | READ | `dateFrom`, `dateTo` + phạm vi | `{data:{dateFrom,dateTo,scope,notes,lines[{...,children}],totals,balanced}}` |
| `GET b02` | READ | `year`, `regime?` + phạm vi | `{data:{form,regime,year,scope,rows,notes}}` |
| `GET b01` | READ | `year`, `regime?` + phạm vi | như B02, dòng có thêm `opening`; dòng phụ `UNMAPPED`, `DIFF` |
| `POST opening-balances` | CREATE, `@AuditLog CREATE_OPENING_BALANCE` | `{entryDate, description?, lines[]}` | `{data:{id}}`: bút toán `MANUAL` chờ duyệt, `extra_data.kind = OPENING_BALANCE`; dòng thiếu `invoiceFlag` mặc định 1 (Sổ tài chính) để B01 mặc định thấy đủ |

Phạm vi (`StatementScopeQueryDto`): `branchId` (trống thì lấy header chi nhánh, trống nữa là toàn công ty; lọc chi nhánh thì loại dòng không có chi nhánh), `book` `FINANCIAL` (cờ dòng 1, mặc định) / `MANAGEMENT` (0) / `ALL`, `includePending` (mặc định chỉ `POSTED`).

## Quy tắc

- `regime` trống thì theo `company_profile_management.accounting_regime` (`CompanyProfileManagementService.getAccountingRegime`, mặc định `TT133` từ 2026-12-23, KINDU-5987). TT200 → `B02-DN`/`B01-DN`, TT133 → `B02-DNN`/`B01-DNN`.
- Gộp theo TK gốc (`base_account_id`); TK con theo chi nhánh/sổ chỉ hiện ở `children` của cân đối phát sinh.
- B02: catalog `constants/b02.catalog.ts`, đo phát sinh theo tiền tố TK (CREDIT/DEBIT/NET_*), tháng 1–12.
- B01: catalog `constants/b01.catalog.ts`, tiền tố dài nhất thắng; rule hai phía đưa dư Nợ sang tài sản, dư Có sang nguồn vốn. Nhóm 5–9 cộng thẳng vào lợi nhuận chưa phân phối (chưa có kết chuyển 911). TK không khớp rule nào vào `UNMAPPED`; `DIFF` = tổng tài sản − tổng nguồn vốn (phải 0).
- Công nợ 131/331 theo số dư ròng của TK, chưa tách theo đối tượng. Các giới hạn này trả ở `notes` dạng mã `StatementNoteCode` (`SOURCE_POSTED`, `SOURCE_WITH_PENDING`, `NET_RECEIVABLE_PAYABLE`, `NO_CLOSING_911`, `UNASSIGNED_BRANCH_EXCLUDED`); web dịch VI/EN (KINDU-5991).
- Số dư đầu kỳ = mọi bút toán trước ngày đầu kỳ; nhập số dư khi go-live bằng `opening-balances` (dùng `JournalEntryCommandService.createManual`), duyệt ở Nhật ký chung v2.
- SQL ở `helpers/financial-statement.sql.ts` (tham số bind `$1..$5`), logic thuần ở `helpers/*-report.helper.ts`, `trial-balance.helper.ts` (có spec).

## Liên quan

- `company-profile-management`: cột `accounting_regime` (migration `20261222230000`).
- `branches-management`: `branch_no` 2 chữ số bắt buộc với chi nhánh còn sống (CHECK, migration `20261222231000`).
- `cashflow-vouchers-management`: B03 trả `form` `B03-DN`/`B03-DNN` theo cùng chế độ.
- Web: `erp-web` module skill `financial-statements-finance`.
