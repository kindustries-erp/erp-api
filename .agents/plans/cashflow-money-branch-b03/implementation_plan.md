# Plan: TK tiền tách theo chi nhánh + Mục đích dòng tiền theo B03-DN

Track: T1 (module V2 có sẵn: `cashflow-vouchers-management`, `posting-flow-finance`, `posting-rules-finance`, `journal-entries-finance`)
Structure: `/erp-api-structure` (service mới < 500 LoC) + `/erp-ui-structure` (component < 180 LoC, i18n VI/EN)
Repo/branch: `erp-api`, `erp-web` · `erp-master` · DB khảo sát: `erp_demo` (`.env` DATABASE_URL)
RequestFeedback: false (OK 2026-12-22)
Plane: KINDU-5930 (Story [account-dimensions] 3, tasks 5932–5945), KINDU-5931 (Story [cashflow-vouchers-management] 1, tasks 5946–5959). Cycle 22/12–26/12 + 29/12–02/01.

## Context

1. **TK tiền chưa tách theo chi nhánh.** Rule `<gốc><XX><Y>` đã chạy cho 131, 1561–1563, 331, 5111–5113, 632. Còn sổ quỹ thì gắn thẳng `1111`, TK ngân hàng gắn `11211/11212/11213`, nên số dư tiền của từng chi nhánh không tách được trên sổ cái. Anh đã chốt:
   - Tách cả 111 và 112.
   - Cờ Y của vế tiền không lấy từ từng dòng thu chi mà đặt trên danh mục sổ quỹ / TK ngân hàng, trong trường **Loại sổ**: `Sổ tài chính` cho Y=1 (mặc định), `Sổ quản trị` cho Y=0.
   - Chi nhánh của vế tiền luôn là chi nhánh của sổ quỹ / TK ngân hàng.
2. **Phân loại dòng tiền bị trùng và lệch B03.** Hiện người dùng phải chọn cả `cashflow_classification` lẫn `cashflow_purpose`, thiếu "trả lãi vay", và TAX gộp cả TNDN lẫn GTGT. Anh đã chốt:
   - Chỉ chọn một trường **Mục đích**; nhóm và mã chỉ tiêu B03 tự suy ra theo chiều thu/chi.
   - Thêm báo cáo B03 tổng hợp theo tháng.
   - Các dòng TAX cũ chuyển sang Thuế GTGT.

## 💡 Giải thích dễ hiểu

**Phần 1, ví dụ.** TK Techcombank 111886 thuộc chi nhánh ĐT (mã số 02), gắn TK kế toán gốc `11211`, Loại sổ = Sổ tài chính. Sau khi bật tách `11211`, hệ thống sinh 6 con, trong đó có `11211021`. Khách trả 10tr vào TK này thì bút toán là Nợ `11211021` / Có `131021`. Nếu đổi Loại sổ của TK đó sang Sổ quản trị thì vế tiền chuyển sang `11211020`. Khi một dòng tiền chia cho 2 chi nhánh (PQ và ĐT), vế đối ứng vẫn chia đôi như hiện nay, còn vế tiền vẫn ghi đủ vào con của ĐT, vì tiền nằm ở TK của ĐT.

**Phần 2, ví dụ.** Kế toán chọn Mục đích "Trả lãi vay" cho một dòng chi 5tr. Hệ thống tự gán:
- nhóm = Hoạt động kinh doanh (OPERATING);
- mã B03 = 04;
- bút toán Nợ 635 / Có 112.

Trên báo cáo B03 tháng 12, dòng này nằm ở chỉ tiêu 04. Nếu là dòng thu thì không hợp lệ, vì "Trả lãi vay" chỉ có chiều chi.

**Câu hỏi của anh về 1331 và 152/153** (trả lời theo code hiện tại, không cần làm thêm):
- **Mua hàng có hóa đơn: hệ thống ghi qua hai chứng từ.**
  1. Hóa đơn đầu vào (quy tắc INVOICE IN) ghi Nợ 152/153/156x/6xx (tiền trước thuế) + Nợ **1331** (thuế) / Có 331 (tổng).
  2. Dòng tiền trả NCC ghi Nợ 331 / Có 112.

  Khi dòng tiền cấn với hóa đơn, phần đã cấn vẫn ghi Nợ 331 (`posting.engine.ts`, nhánh `settlements`). 1331 đã nằm ở bút toán hóa đơn, nên dòng tiền **không tách 1331 khỏi 331**; tách thêm sẽ ghi thuế hai lần. Kết quả: 331 về 0 và 1331 đúng bằng thuế trên hóa đơn.
- **Hạch toán vào 152/153 đã được hỗ trợ, nhưng ở hóa đơn chứ không ở dòng tiền.** Có hai cách:
  - chọn phân loại hóa đơn: `WORKSHOP_CONSUMABLES` → 152, `GARAGE_TOOLS_EQUIPMENT` / `OFFICE_IT_FACILITIES` → 153;
  - hoặc gắn TK theo mã hàng (`itemLines`).

  Dòng tiền chỉ cần mục đích "Trả NCC". Nếu dòng tiền hạch toán thẳng vào 152 thì khi hóa đơn về sẽ bị ghi kho hai lần. Vì vậy em không thêm mục đích "mua CCDC" cho dòng tiền.

## Thiết kế

```mermaid
graph LR
  M[Sổ quỹ / TK NH<br/>branch + book_type + TK gốc] --> A[cashflow-posting-source.adapter<br/>moneyDimension]
  A --> E[journal-entry-command<br/>split CN → pin vế tiền → resolve con]
  P[Mục đích] --> C[catalog: nhóm + mã B03 theo chiều]
  C --> R[posting rule CLASSIFICATION:PURPOSE]
  C --> B[Báo cáo B03 theo tháng]
```

**Phần 1, TK tiền theo chi nhánh**
- DB: thêm cột `book_type varchar(20) NOT NULL DEFAULT 'FINANCIAL'`, CHECK `FINANCIAL|MANAGEMENT`, vào `finance_bank_accounts` và `finance_cash_books`.
- Danh mục lưu **TK gốc** (`1111`, `11211`…). `assertLinks` trong `cashflow-master.service.ts` chặn TK con của chi nhánh khác hoặc Y khác Loại sổ. Nếu chọn đúng TK con thì đưa về TK gốc.
- `PostingSource` (`v2/core/flows/posting/contracts`) thêm `pinnedDimensions?: {accountId, branchId, invoiceFlag}[]`. Adapter dòng tiền điền giá trị cho vế tiền: TK gốc, chi nhánh danh mục, `book_type` → 1/0.
- Helper mới `pinLineDimensions(lines, pins)` trong `journal-entries-finance/helpers/journal-entry.helper.ts`. Helper chạy sau `splitLinesByBranch` và trước `dimensions.resolve`, ở cả 3 chỗ trong `journal-entry-command.service.ts` (dòng ~71, ~99, ~263), rồi gộp các dòng tiền trùng khóa. Dùng lại `resolveDimensionAccounts` sẵn có; resolver không đổi.
- **Trộn Y0/Y1 (anh chốt "tự sinh bút toán chuyển sổ")**. Cấn trừ không bị chặn. Y của từng vế lấy như sau:
  - Vế tiền theo Loại sổ của TK tiền.
  - Vế đã cấn theo Y của chứng từ đích (hóa đơn = 1; sau này thêm đích phiếu dịch vụ hoặc phiếu nhập thì theo Y của phiếu đó).
  - Phần chưa cấn theo **Trạng thái hóa đơn** mới của dòng tiền (cột `invoice_status`, thay cho `has_invoice`):

    | Trạng thái | Ý nghĩa | Y |
    |---|---|---|
    | `HAS` Có HĐ | đã có hóa đơn hoặc chứng từ | 1 |
    | `NONE` Không HĐ | chốt sẽ không có | 0 |
    | `PENDING` Chưa có HĐ | trả trước NCC / khách trả trước, chắc chắn sẽ có HĐ. Ghi 331/131 (trả trước), không dùng 335 | 1 |
    | trống (chưa khai) | | theo Y của vế tiền |

    Dòng đã cấn hết với hóa đơn tự chuyển `HAS`. Danh sách dòng tiền có chip/bộ lọc "Chưa có HĐ" để theo dõi các khoản đang chờ hóa đơn.

  Sau khi gán xong Y và chi nhánh, hàm thuần mới `balanceBooks(lines, bookTransferAccountId)` (`v2/core/flows/posting/engines/posting-book-balance.ts`) cộng Nợ − Có theo từng cặp (chi nhánh, Y). Cặp nào lệch thì thêm một dòng vào TK trung gian "Chuyển giữa sổ" cùng chi nhánh và Y. Kết quả là mỗi sổ và mỗi chi nhánh đều tự cân, còn TK trung gian có tổng bằng 0. Dòng tiền chia nhiều chi nhánh cũng được hàm này xử lý luôn.
  - Ví dụ #1: khách không lấy HĐ trả 3tr vào TK công ty của ĐT. Bút toán: Nợ `11211021` 3tr / Có `1388021` 3tr; Nợ `1388020` 3tr / Có `131020` 3tr.
  - TK trung gian: thêm mã mặc định `bookTransferId` vào `PostingDefaults` (`posting-rule-reader.service.ts`). Migration tạo `138` / `1388` "Chuyển giữa sổ" nếu DB chưa có (demo chưa có), bật `is_split`. Sau đó sinh tài khoản con như 111/112.
  - Hàm chạy trong `journal-entry-command.service.ts` sau `pinLineDimensions` và trước `dimensions.resolve`. Bút toán không lệch thì không thêm dòng nào, nên bút toán cũ không đổi `linesSignature`.
  - Chi tiết bút toán (UI) hiện dòng chuyển sổ kèm nhãn "Chuyển giữa sổ", để kế toán biết dòng nào do hệ thống tự sinh.
- `fingerprintSource`: nếu bút toán có `dimensional`, thêm `pinnedDimensions` vào dấu vân tay. Nhờ vậy đổi Loại sổ hoặc chi nhánh của danh mục thì bút toán chưa khóa sẽ được hạch toán lại.
- Web: 2 drawer cài đặt (`BankAccountDrawer.hook.tsx`, `CashFundDrawer.tsx`, file V1, chỉ sửa tại chỗ, không tách) thêm field Loại sổ. Mutation chuyển sang API V2 `/api/v2/cashflow-vouchers-management/{bank-accounts,cash-books}` (API này đã có), và combobox chỉ hiện TK gốc 111x/112x.
- Cấu hình dữ liệu: sau khi deploy, bật tách và bấm "Sinh tài khoản con" cho `1111`, `1121x` bằng chức năng có sẵn. Em làm trên demo; staging/production thì anh làm, hoặc em làm khi anh duyệt riêng.

**Phần 2, Mục đích theo B03** (giữ nguyên 2 cột DB; nhóm do server tự suy, mã rule `CLASSIFICATION:PURPOSE` giữ format)

| Mục đích | Nhóm | B03 thu | B03 chi | Rule (vế đối ứng) |
|---|---|---|---|---|
| CUSTOMER_PAYMENT, INSURANCE_CLAIM | OPERATING | 01 | – | 131 (có sẵn) |
| SUPPLIER_PAYMENT, OPEX, RENT | OPERATING | – | 02 | có sẵn |
| SALARY, SOCIAL_INSURANCE | OPERATING | – | 03 | có sẵn |
| **INTEREST_EXPENSE** (mới) | OPERATING | – | 04 | 635 |
| **TAX_CIT** (mới) | OPERATING | – | 05 | 3334 |
| **TAX_VAT** (thay TAX) | OPERATING | – | 07 | 33311 (đổi mã rule TAX cũ) |
| **TAX_OTHER** (mới) | OPERATING | – | 07 | 3338 |
| ADVANCE, REFUND, BANK_FEE, OTHER | OPERATING | 06 | 07 | có sẵn / OTHER không rule |
| ASSET_PURCHASE / ASSET_DISPOSAL | INVESTING | 22 | 21 | có sẵn |
| **LENDING** (mới) | INVESTING | 24 | 23 | 1283 |
| INVESTMENT | INVESTING | 26 | 25 | 228 |
| INTEREST_INCOME | INVESTING | 27 | – | có sẵn |
| CAPITAL | FINANCING | 31 | 32 | 4111 |
| LOAN | FINANCING | 33 | 34 | có sẵn |
| **DIVIDEND_PAID** (mới) | FINANCING | – | 36 | 3388 |
| INTERNAL_TRANSFER | OTHER | không lên B03 | | – |

- Hằng số mới `CASHFLOW_PURPOSE_CATALOG` nằm trong `constants/cashflow-attributes.constants.ts`. `CASHFLOW_PURPOSES_BY_CLASSIFICATION` và `isPurposeAllowed` được sinh lại từ catalog để code cũ vẫn chạy. Thêm `b03CodeOf(purpose, direction)` và `isPurposeAllowedForDirection`.
- Command service (`cashflow-management-command.service.ts`): client chỉ cần gửi `cashflowPurpose`. Server tự gán `cashflowClassification`, và chặn mục đích sai chiều. DTO vẫn nhận `classification` để tương thích, nhưng server ghi đè.
- Migration dữ liệu:
  - `cashflow_vouchers_management`: TAX → TAX_VAT; OTHER/OTHER → OPERATING/OTHER.
  - `posting_rules_finance`: đổi mã `OPERATING:TAX` → `OPERATING:TAX_VAT`.
  - Seed rule cho các mục đích mới, chỉ seed khi TK có trong danh mục; TK nào thiếu thì bỏ qua và ghi log.
  - Bút toán TAX đã ghi có dòng không đổi, nên `linesSignature` giữ nguyên và sync không sinh bản mới.
- Báo cáo B03: `GET /api/v2/cashflow-vouchers-management/reports/b03?year=&branchId=`, xử lý trong service mới `cashflow-b03-report.service.ts`. Kết quả là ma trận chỉ tiêu × 12 tháng:
  - các chỉ tiêu dòng (01–07, 21–27, 31–36);
  - các dòng tổng 20/30/40/50;
  - 60 = số dư đầu kỳ từ `masterBalancesSql`, 70 = 60 + 50;
  - dòng "Chưa phân loại" để thấy phần lệch;
  - chuyển nội bộ bị loại khỏi báo cáo.
- Web:
  - Drawer dòng tiền bỏ ô Nhóm, chỉ còn ô Mục đích, lọc theo chiều thu/chi và hiện mã B03 cạnh nhãn.
  - Cập nhật mirror `cashflowAttributes.ts` (core) và `useClassificationOptions.ts` (posting rules).
  - Thêm tab "Báo cáo B03" ở trang dòng tiền V2, dạng bảng chỉ tiêu × tháng, i18n VI/EN.
- Ngoài phạm vi, **làm plan riêng**: luồng "nhận hàng/dịch vụ chưa có HĐ" ghi Có 335, khi hóa đơn về chuyển Nợ 335 / Có 331 (phiếu nhập kho, phiếu chi phí, đối chiếu hóa đơn đầu vào); cờ "chờ xuất HĐ" cho phiếu dịch vụ (doanh thu vẫn ghi 511 khi hoàn thành; 3387 chỉ cho khách trả trước dịch vụ chưa làm).
- Ngoài phạm vi: V1 (`bank-transactions-core`, giữ nguyên theo rule đóng băng V1); phân loại 916 dòng BANK chưa có mục đích; tách tài khoản trên staging/production.

**Rollback**: migration có `down` (bỏ cột `book_type`, đổi TAX_VAT về TAX, xóa rule đã seed). Muốn bỏ tách 111/112 thì dùng chức năng tắt tách sẵn có rồi đồng bộ hạch toán lại.
**Bảo mật/đồng thời**: dùng RBAC sẵn có của controller dòng tiền. Ghi danh mục vẫn trong transaction với `pessimistic_write` như hiện tại. Endpoint báo cáo chỉ đọc, tham số SQL bind.

## 🔎 Tiền lệ trên Plane
| Item | State | Giống/khác |
|---|---|---|
| KINDU-5375..5413 [account-dimensions] | Done | nền tách TK con XXY; việc này mở rộng cho 111/112 → tạo mới có liên kết |
| KINDU-4696 [cashflow-vouchers-management] 3.2.2 | Done | UI TK theo mục đích; việc này đổi danh mục mục đích → tạo mới có liên kết |

## Task Breakdown

Plane: Story `[account-dimensions] TK tiền theo chi nhánh` và Story `[cashflow-vouchers-management] Mục đích B03`. Liên kết tiền lệ KINDU-5385…5405 (account-dimensions) và KINDU-4696. Ngày 2026-12-22 → 2026-12-31.

**Phase 1 — DB**
- [x] 1.1.1 Migration `book_type` cho `finance_bank_accounts` và `finance_cash_books`, và tạo `138`/`1388` "Chuyển giữa sổ" (bật `is_split`) nếu DB chưa có · Files: `[NEW] src/migrations/2026122210…-AddBookTypeToFinanceMasters.ts` · DoD: chạy up/down sạch trên demo · Verify: `bun run migration:run` + `\d finance_cash_books`
- [x] 1.1.3 Migration `invoice_status` (HAS/NONE/PENDING, nullable) cho `cashflow_vouchers_management`; backfill `has_invoice` true→HAS, false→NONE, dòng đã cấn hết hóa đơn→HAS; giữ `has_invoice` đồng bộ một thời gian để tương thích · Files: `[NEW] src/migrations/…-AddCashflowInvoiceStatus.ts` · Verify: query đếm theo trạng thái
- [x] 1.1.2 Migration mục đích: TAX→TAX_VAT, đổi mã rule, seed rule mới · Files: `[NEW] src/migrations/…-CashflowPurposeB03.ts` · DoD: `count(*) where cashflow_purpose='TAX'` = 0; có các rule mới · Verify: query SQL

**Phase 2 — API**
- [x] 2.1.1 Entity, DTO và SQL danh mục có `bookType` · Files: `entities/finance-cash-book.entity.ts`, `finance-bank-account.entity.ts`, `dto/finance-*.dto.ts`, `helpers/cashflow-master.sql.ts` · Verify: `bunx jest cashflow-master`
- [x] 2.1.2 `assertLinks`: chuẩn hóa về TK gốc, chặn TK con sai chi nhánh hoặc sai Y · Files: `services/cashflow-master.service.ts` (+spec) · Verify: `bunx jest cashflow-master.service`
- [x] 2.2.1 `pinnedDimensions` trong contract và fingerprint · Files: `v2/core/flows/posting/contracts/posting-flow-core.contract.ts`, `engines/posting.engine.ts` (+spec) · Verify: `bunx jest posting.engine`
- [x] 2.2.2 Adapter dòng tiền điền pin cho vế tiền · Files: `posting-flow-finance/adapters/cashflow-posting-source.adapter.ts`, `helpers/posting-source.mapper.ts` (+spec) · Verify: `bunx jest posting-source`
- [x] 2.2.3 `pinLineDimensions` và gọi ở 3 chỗ trong journal command · Files: `journal-entries-finance/helpers/journal-entry.helper.ts`, `services/journal-entry-command.service.ts` (+spec) · DoD: dòng tiền chia 2 CN thì vế tiền vào 1 TK con của CN danh mục, bút toán cân · Verify: `bunx jest journal-entry`
- [x] 2.2.4 Y từng vế: vế tiền theo Loại sổ, phần cấn theo đích, phần còn lại theo `invoice_status` (bảng trên) · Files: `posting-flow-finance/helpers/posting-source.mapper.ts`, `adapters/cashflow-posting-source.adapter.ts` (+spec) · Verify: `bunx jest posting-source`
- [x] 2.2.7 Entity/DTO/command/query dòng tiền nhận `invoiceStatus`; cấn hết hóa đơn thì tự `HAS`; stats chip "Chưa có HĐ" · Files: `entities/cashflow-voucher-management.entity.ts`, `dto/cashflow-management-command.dto.ts`, `services/cashflow-management-command.service.ts`, `services/cashflow-analytics.service.ts` (+spec) · Verify: `bunx jest cashflow-management-command cashflow-analytics`
- [x] 2.2.5 Hàm thuần `balanceBooks` + default `bookTransferId` · Files: `[NEW] v2/core/flows/posting/engines/posting-book-balance.ts` (+spec), `posting-rules-finance/services/posting-rule-reader.service.ts` · DoD: test đủ 5 use case (khách không HĐ trả vào TK công ty; trả gộp Y0+Y1; 1 hóa đơn từ 2 TK khác sổ; chia 2 chi nhánh; không lệch thì không thêm dòng); mỗi (chi nhánh, Y) tự cân · Verify: `bunx jest posting-book-balance`
- [x] 2.2.6 Gọi `balanceBooks` ở 3 chỗ trong journal command · Files: `journal-entries-finance/services/journal-entry-command.service.ts` (+spec) · Verify: `bunx jest journal-entry-command`
- [x] 2.3.1 Catalog mục đích + `b03CodeOf` · Files: `constants/cashflow-attributes.constants.ts` (+spec) · Verify: `bunx jest cashflow-attributes`
- [x] 2.3.2 Command tự suy nhóm, chặn sai chiều · Files: `services/cashflow-management-command.service.ts`, `dto/cashflow-management-command.dto.ts` (+spec) · Verify: `bunx jest cashflow-management-command`
- [x] 2.3.3 Nhãn/export theo mục đích mới · Files: `constants/cashflow-labels.ts`, `posting-rules-finance/services/posting-rule-coverage.service.ts` · Verify: `bunx jest cashflow-labels posting-rule-coverage`
- [x] 2.4.1 Service và SQL báo cáo B03 · Files: `[NEW] services/cashflow-b03-report.service.ts` (+spec), `[NEW] helpers/cashflow-b03.sql.ts` · DoD: 70 = 60 + 50 trên dữ liệu test · Verify: `bunx jest cashflow-b03`
- [x] 2.4.2 Route `reports/b03` (controller đọc + facade) · Files: `controllers/cashflow-management-read.controller.ts`, `cashflow-vouchers-management.facade.ts` · Verify: `bunx jest cashflow-management-read.controller`

**Phase 3 — Web**
- [x] 3.1.1 Drawer TK ngân hàng: field Loại sổ, API V2, lọc TK gốc · Files: `src/modules/settings/components/BankAccountDrawer.hook.tsx`, `BankAccountDrawer.tsx`/`.type.ts` · Verify: `bunx vitest related <files>`
- [x] 3.1.2 Drawer sổ quỹ: như trên · Files: `src/modules/settings/components/CashFundDrawer.tsx`, `bankStatementApi.ts` (type) · Verify: `bunx vitest related`
- [x] 3.2.1 Mirror catalog mục đích + i18n · Files: `v2/core/cashflow-vouchers/domain/value-objects/cashflowAttributes.ts`, locale VI/EN · Verify: `bunx vitest run cashflowAttributes`
- [x] 3.2.2 Drawer dòng tiền chỉ chọn Mục đích, lọc theo chiều, hiện mã B03 · Files: `drawers/cashflow-management-drawer/CashflowManagementDrawer.form.tsx`, `.form.hook.ts` · Verify: `bunx vitest run CashflowManagementDrawer`
- [x] 3.2.4 Ô "Hóa đơn: Có / Không / Chưa có" ở drawer dòng tiền + chip "Chưa có HĐ" ở danh sách · Files: `drawers/cashflow-management-drawer/CashflowManagementDrawer.form.tsx`, `pages/cashflow-management-list/CashflowManagementPage.chip.ts` · Verify: `bunx vitest related`
- [x] 3.2.3 Mục đích ở phiếu nhập tay và tùy chọn posting rule · Files: `drawers/cashflow-manual-drawer/CashflowManualDrawer.helper.ts`, `v2/core/posting-rules/api/queries/useClassificationOptions.ts` · Verify: `bunx vitest related`
- [x] 3.3.1 API + query báo cáo B03 · Files: `api/cashflowManagementApi.ts`, `[NEW] api/queries/useCashflowB03Query.ts` · Verify: `bunx vitest related`
- [x] 3.3.2 Tab "Báo cáo B03" (organism bảng chỉ tiêu × tháng) · Files: `[NEW] components/organisms/cashflow-b03-report/*`, `pages/cashflow-management-list/CashflowManagementListPage.tabs.tsx` · Verify: `bunx vitest run CashflowB03Report`

**Phase 4 — QC**
- [x] 4.1.1 Type-check, test liên quan hai repo · Verify: `bun run type:check` (api, web)
- [x] 4.1.2 Demo: chạy migration; bật tách và sinh con cho 1111/1121x/1388; kiểm tra case khách không HĐ trả vào TK công ty sinh đúng cặp dòng 1388, lọc từng Y thì bút toán cân; hạch toán lại tháng 12. Kiểm tra vế tiền vào `…021`, dòng chia 2 CN, đổi Loại sổ sang `…020`, B03 khớp 70 = 60 + 50 · E2E bằng tài khoản `ai-test-*`
- [x] 4.1.3 E2E hướng dẫn kèm ảnh (KINDU-5960) · Verify: `bun run e2e:cashflow-b03-guide` 14/14
- [/] 4.2.1 Cập nhật Module Skill (`cashflow-vouchers-management`, `posting-flow-finance`, `posting-rules-finance`, `account-dimensions` nếu có) + `/sync-agents`; commit và push `erp-master` theo `/erp-git-workflow`

## Truy vết AC
| AC | Task |
|---|---|
| AC-1 Vế tiền theo CN + Loại sổ của danh mục | 1.1.1, 2.1.x, 2.2.x, 3.1.x, 4.1.2 |
| AC-1b Cấn chéo sổ được; mỗi (chi nhánh, Y) tự cân qua TK chuyển giữa sổ | 1.1.1, 2.2.4–2.2.6, 4.1.2 |
| AC-1c Dòng tiền phân biệt Có / Không / Chưa có HĐ; Chưa có ghi Y1 | 1.1.3, 2.2.4, 2.2.7, 3.2.4 |
| AC-2 Chỉ chọn Mục đích, nhóm + B03 tự suy, chặn sai chiều | 2.3.x, 3.2.x |
| AC-3 Mục đích mới có quy tắc hạch toán; TAX cũ → TAX_VAT | 1.1.2, 2.3.3 |
| AC-4 Báo cáo B03 theo tháng | 2.4.x, 3.3.x |

Consistency Check: đạt. Thứ tự DB → API → UI → QC; file V1 chỉ sửa tại chỗ; không ghi staging/production.
