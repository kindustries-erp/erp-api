# Kho garage theo phiếu dịch vụ và hóa đơn, Đợt 2: Kế Hoạch Triển Khai (erp-api + erp-web)

Track: T2 (mở rộng module V2 sẵn có, thêm module V2 mới bằng plop; không đụng V1)
Structure: /erp-api-structure + /erp-ui-structure
Consistency Check: đạt (bảng truy vết AC bên dưới; không có task mồ côi)
Plane: tạo sau `OK` (project KINDU), module đề xuất `garage-stock-flow`
RequestFeedback: false (đã duyệt 2026-12-20)
Slug lưu bản chốt: `erp/erp-api/.agents/plans/garage-stock-flow/implementation_plan.md`

## Context

Đợt 1 (KINDU-5375, KINDU-5376, đã deploy demo 2026-12-20) dựng nền: tài khoản con `<gốc><XX><Y>`, nhóm hàng garage gắn tài khoản kho, doanh thu, giá vốn. Đợt 2 làm phần còn lại của ý tưởng ban đầu: phiếu dịch vụ garage trừ kho thật, xuất hóa đơn trừ kho hóa đơn (kho ảo), và hạch toán giá vốn từ kho.

Khảo sát 2026-12-20 (code `erp-master`, DB `erp_demo`, chỉ đọc):

- **Đã có**: core kho V2 `core/flows/inventory-movements` (sổ theo `ledger_scope`, giá bình quân, ghi sổ và đảo), sổ `GARAGE`, phiếu xuất kho `garage_stock_issues` có ghi sổ và hủy, trang `/garage-stock-vouchers` và `/garage-stock-balances`.
- **Chưa có**: liên kết phiếu dịch vụ sang kho, kho hóa đơn, danh mục xuất hóa đơn, hạch toán từ phiếu kho, màn tạo phiếu xuất trên web.
- **Vướng mắc**:
  - Dòng phiếu (`case_lines_garage.product_code`) và dòng hóa đơn (`finance_invoice_items.item_code`, cho phép rỗng) là chữ tự do, không FK tới `items_garage`. Trên demo, 398 mã phụ tùng của phiếu không mã nào có trong danh mục hay có tồn.
  - Sổ kho chặn âm (`stock-movement-engine.service.ts` dòng 67).
  - `buildPosting` chỉ chọn tài khoản theo cả chứng từ, chưa theo mã hàng; hai chỗ hard-code scope ↔ loại nguồn trong `abstract-posting-flow.service.ts` (dòng 141, 364).
  - `garage_stock_issues` chưa có cột tham chiếu chứng từ nguồn.

Anh đã đồng ý phạm vi và cách chia hai chặng. Bốn điểm em hỏi chưa có câu trả lời riêng, nên plan dùng phương án em khuyến nghị và ghi ở mục User Review để anh sửa nếu cần.

## 🔎 Tiền lệ trên Plane

- `[inventory-movements-garage-vouchers]` KINDU-4560…4564 (stats và menu kho garage V2): Done. Quyết định: tạo mới có liên kết.
- `[garage-tabs-regroup]` KINDU-3737: Done. Tạo mới có liên kết.
- `[account-dimensions]` KINDU-5375, KINDU-5376 (Đợt 1): Done. Đợt 2 là việc nối tiếp, tạo mới có liên kết.
- Không có work item nào về phiếu dịch vụ trừ kho, kho hóa đơn hay hạch toán từ kho.

## 📝 Spec

**Mục tiêu**: tồn kho thật giảm theo phiếu dịch vụ, tồn kho hóa đơn tăng giảm theo hóa đơn mua bán, và giá vốn được hạch toán từ phiếu xuất kho vào đúng tài khoản con.

**Phạm vi**

- Chặng A: phiếu dịch vụ sinh phiếu xuất kho thật; hạch toán Nợ 632 / Có 156 từ phiếu xuất; màn phiếu xuất trên web.
- Chặng B: sổ kho hóa đơn, ghép dòng hóa đơn với mã hàng, danh mục xuất hóa đơn.
- Giữa hai chặng có cổng dừng: xong Chặng A em báo kết quả, anh xác nhận rồi mới làm Chặng B.

**Ngoài phạm vi**

- Nhập tồn đầu kỳ và bổ sung danh mục mã hàng cho dữ liệu thật (việc nghiệp vụ; dùng phiếu nhập khác hoặc điều chỉnh sẵn có).
- Trừ kho hồi tố cho phiếu dịch vụ cũ; phiếu nhập từ luồng đồng bộ KGara (chỉ xử lý phiếu đổi trạng thái hoặc sửa dòng qua V2 sau ngày bật).
- Kho theo vị trí (`warehouse_code`), lô, serial; kho VinFast; kho V1 `erp_inventory_*`.
- Lập hóa đơn điện tử từ ERP (hóa đơn vẫn về qua đồng bộ GDT và nhập XML).
- Hạch toán từ phiếu nhập kho và phiếu điều chỉnh.

**Tiêu chí chấp nhận**

| AC | Nội dung | Task | Verification |
| :--- | :--- | :--- | :--- |
| `AC-1` | Phiếu sang Đang sửa sinh đúng một phiếu xuất kho gắn phiếu dịch vụ, dòng gộp theo mã phụ tùng; chạy lại không sinh trùng | 1.1.1, 1.2.1, 2.2.1, 2.2.2, 2.3.1 | spec `case-stock-issue.planner` và `garage-case-stock-issue.service` |
| `AC-2` | Đủ tồn thì phiếu xuất ghi sổ; thiếu tồn hoặc mã chưa có trong danh mục thì phiếu xuất ở nháp kèm lý do, phiếu dịch vụ vẫn đổi trạng thái | 2.2.2, 2.2.3 | spec service case thiếu tồn |
| `AC-3` | Sửa dòng phụ tùng khi Đang sửa thì phiếu xuất khớp lại; hủy phiếu hoặc lùi về Đã báo giá thì hoàn kho | 2.2.2, 2.3.2 | spec service case sửa dòng và hủy |
| `AC-4` | Chưa đặt ngày bật thì hành vi phiếu dịch vụ y như hiện tại | 2.3.1 | spec `case-command.service` case tắt |
| `AC-5` | Phiếu xuất đã ghi sổ sinh bút toán Nợ giá vốn / Có hàng tồn theo tài khoản hiệu lực của từng mã hàng; thiếu tài khoản thì cảnh báo `ITEM_ACCOUNT_MISSING`, không duyệt được | 2.4.1, 2.4.2, 2.4.3, 2.4.4 | spec `posting.engine` và `stock-issue-posting-source.adapter` |
| `AC-6` | Bút toán kho rơi vào tài khoản con đúng chi nhánh; Y = 1 khi phiếu có hóa đơn bán ra liên kết, ngược lại 0; liên kết hóa đơn sau thì bút toán chờ duyệt thành stale | 2.4.3, 2.4.5 | spec adapter hai trường hợp Y |
| `AC-7` | Web: phiếu dịch vụ hiện phiếu xuất kho liên kết và trạng thái; tạo, sửa, ghi sổ, hủy phiếu xuất trên `/garage-stock-vouchers` | 3.1.1, 3.2.1, 3.2.2, 3.3.1 | vitest từng file + E2E 4.2.1 |
| `AC-8` | Hóa đơn mua vào ghi tăng kho hóa đơn, hóa đơn bán ra ghi giảm, theo dòng đã ghép mã hàng; hóa đơn hủy thì đảo | 5.1.1, 5.1.2, 6.1.1, 6.2.1, 6.2.2, 6.2.3 | spec `invoice-stock.planner` và `garage-invoice-stock.service` |
| `AC-9` | Dòng hóa đơn tự ghép theo mã hoặc tên đã học; dòng chưa ghép nằm ở danh sách chờ, ghép tay được và lần sau tự ghép | 5.1.2, 6.2.1, 6.3.1 | spec `invoice-item-match.service` |
| `AC-10` | Danh mục xuất hóa đơn: tồn kho hóa đơn theo mã hàng, kèm tồn thật để so; có thẻ kho hóa đơn | 6.3.2, 7.1.1, 7.2.1, 7.2.2 | spec query + vitest + E2E 8.2.1 |

## ⚠️ User Review Required

> Bốn lựa chọn dưới đây là phương án em khuyến nghị, đang dùng làm mặc định. Anh đổi cái nào thì nói, em sửa plan trước khi làm.
>
> 1. **Lúc trừ kho: khi phiếu sang Đang sửa.** Phiếu Hoàn thành giữ nguyên phiếu xuất; mở lại không hoàn kho.
> 2. **Thiếu tồn: không chặn phiếu dịch vụ.** Phiếu xuất nằm ở nháp kèm lý do; thủ kho nhập hàng rồi bấm ghi sổ. Quy tắc chặn âm của sổ kho giữ nguyên.
> 3. **Kho hóa đơn: nhập theo hóa đơn mua, xuất theo hóa đơn bán.** Danh mục xuất hóa đơn là tồn của sổ này. Hóa đơn bán vượt tồn kho hóa đơn không bị chặn (hóa đơn đã phát hành), chỉ đánh dấu thiếu.
> 4. **Giá vốn: hạch toán theo kho thật, Y theo phiếu.** Kho hóa đơn ở đợt này chỉ để theo dõi số lượng, không sinh bút toán.
>
> Điểm khác cần anh biết:
> - **Bật bằng ngày bắt đầu** `GARAGE_CASE_STOCK_ISSUE_FROM` trong env của từng môi trường. Chưa đặt thì tính năng tắt. Phiếu tạo trước ngày này không bị trừ kho.
> - **Chỉ dòng phụ tùng** (`product_type_code` khác `DV`, có mã, số lượng dương) mới trừ kho.
> - **Mã chưa có trong danh mục không tự tạo.** Phiếu xuất ở nháp với lý do "mã hàng chưa có trong danh mục". Lý do: mã hàng cần nhóm để có tài khoản; tự tạo sẽ ra hàng không nhóm.
> - **Chi nhánh của sổ kho**: phiếu xuất dùng cùng quy ước chi nhánh với phiếu nhận hàng mua (hiện tồn kho demo đều không gắn chi nhánh). Nếu anh muốn tồn tách theo chi nhánh thì cần quyết định riêng, vì ảnh hưởng cả luồng nhập.
> - **Bút toán đã duyệt không bị viết lại** khi liên kết hóa đơn sau; chỉ bút toán chờ duyệt thành stale.

## ❓ Open Questions

- [ ] `[CẦN LÀM RÕ]` Nhóm loại hàng nào ngoài `PT` cũng trừ kho (VF, VT, CCDC)? Giả định: mọi loại khác `DV` và `CK`.
- [ ] `[CẦN LÀM RÕ]` Đơn giá nhập kho hóa đơn. Giả định: đơn giá trước thuế trên dòng hóa đơn mua.
- [ ] `[CẦN LÀM RÕ]` Hóa đơn nào thuộc garage ở Chặng B. Giả định: mọi hóa đơn có ít nhất một dòng ghép được mã hàng garage; dòng dịch vụ bỏ qua.

## 🏛️ Thiết kế kỹ thuật

### Luồng Chặng A

```mermaid
graph LR
    C[Phiếu dịch vụ: đổi trạng thái / sửa dòng] --> P[Port CASE_STOCK_ISSUE_SYNC]
    P --> PL[planCaseIssue: gộp dòng phụ tùng theo mã]
    PL --> V[(garage_stock_issues + source_id)]
    V -->|đủ tồn, đủ mã| E[StockMovementEngine.post sổ GARAGE]
    V -.thiếu.-> D[Nháp + lý do trong extra_data]
    E --> EV[DOCUMENT_CHANGED scope STOCK]
    EV --> A[StockIssuePostingSourceAdapter]
    A --> B[buildPosting: dòng dựng sẵn theo mã hàng]
    B --> R[resolveDimensionAccounts: chi nhánh + Y]
    R --> J[(journal_entries_finance)]
```

- Đồng bộ là hàm idempotent `syncCase(manager, caseId, actorId)`: tính trạng thái mong muốn từ phiếu, so với phiếu xuất hiện có, rồi tạo, thay hoặc hủy. Phiếu xuất đã ghi sổ mà dòng đổi thì hủy (đảo sổ) và tạo phiếu mới; không sửa sổ đã ghi.
- Nối vào `cases-garage` bằng port lười qua `ModuleRef`, cùng mẫu `NATIVE_CASE_DEBT_SYNC` (`helpers/native-case-debt.notify.ts`), nên `cases-garage` không import module kho.
- Hạch toán: `PostingSource` thêm `lines?` (dòng dựng sẵn: tài khoản, bên, số tiền). Có `lines` thì `buildPosting` dùng thẳng, bỏ qua quy tắc. Adapter tính tài khoản bằng `resolveGarageItemAccounts`, gộp theo cặp tài khoản, số tiền lấy `amount` của dòng phiếu xuất (giá vốn bình quân lúc ghi sổ).

### Luồng Chặng B

```mermaid
graph LR
    H[Hook sau đồng bộ hóa đơn / ghép tay] --> M[InvoiceItemMatchService: mã, tên đã học]
    M --> L[(invoice_item_links_garage)]
    L -->|MATCHED| S[GarageInvoiceStockService]
    S -->|HĐ mua| IN[engine.post IN sổ GARAGE_INVOICE]
    S -->|HĐ bán| OUT[engine.post OUT sổ GARAGE_INVOICE]
    OUT -.thiếu tồn.-> SH[đánh dấu SHORT, không chặn]
    L -->|PENDING| Q[Danh sách chờ ghép]
```

### Database Contract (mỗi chặng một migration, có `up()` và `down()`)

| Bảng | Thay đổi | Chặng |
| :--- | :--- | :--- |
| `garage_stock_issues` | `source_type varchar(32) null`, `source_id uuid null`; unique partial `(source_type, source_id) where not is_deleted and status <> 'CANCELLED' and source_id is not null` | A |
| `garage_invoice_stock_balances`, `garage_invoice_stock_transactions`, `garage_invoice_stock_cost_layers` (mới) | cùng cấu trúc ba bảng sổ `GARAGE`, `ledger_scope = 'GARAGE_INVOICE'` | B |
| `invoice_item_links_garage` (mới) | `id`, `invoice_id`, `invoice_item_id` unique, `direction`, `item_code null`, `qty`, `unit_cost`, `status` (`PENDING`/`MATCHED`/`POSTED`/`SHORT`/`IGNORED`), `matched_by` (`AUTO`/`MANUAL`), `note`, timestamps | B |
| `item_invoice_aliases_garage` (mới) | `id`, `item_code`, `alias_normalized`, `unit null`, `is_deleted`, timestamps; unique partial `(alias_normalized, coalesce(unit,''))` | B |

Không thêm cột vào `cases_garage`, `case_lines_garage`, `finance_invoices`, `finance_invoice_items`.

### API Contract

| Endpoint | Thay đổi | Quyền | Chặng |
| :--- | :--- | :--- | :--- |
| `GET api/v2/inventory-movements-garage-issues` và `:id` | thêm `sourceType`, `sourceId`, `sourceCode`, `pendingReason`; filter `sourceId` | `garage_stock_issues` sẵn có | A |
| `GET api/v2/cases-garage/:id` | thêm `stockIssue: { id, voucherNo, status, pendingReason } \| null` | không đổi | A |
| Luồng hạch toán | scope `STOCK`, loại nguồn `STOCK_ISSUE`; cảnh báo `ITEM_ACCOUNT_MISSING` | không đổi | A |
| `GET api/v2/inventory-movements-garage-invoice-ledger/balances`, `transactions`, `stats` (mới) | danh mục xuất hóa đơn; `balances` thêm `realQtyOnHand` | resource mới `garage_invoice_stock` | B |
| `GET api/v2/inventory-movements-garage-invoice-ledger/links` (mới) | danh sách dòng hóa đơn theo trạng thái ghép, `{ items, pagination }` | `garage_invoice_stock` READ | B |
| `PATCH api/v2/inventory-movements-garage-invoice-ledger/links/:id` (mới) | body `{ itemCode }` ghép tay hoặc `{ ignored: true }` | `garage_invoice_stock` UPDATE | B |

### Hàm và file dùng lại (đường dẫn từ `erp/erp-api/src/v2/`)

- `core/flows/inventory-movements/services/stock-movement-engine.service.ts`: `post`, `reverse`.
- `modules/inventory-movements-garage-issues/services/inventory-movements-garage-issue-command.service.ts`: `createDraft`, `transition` của phiếu xuất.
- `modules/procurement-process-garage/services/garage-procurement-process-stock.adapter.ts`: mẫu ghi sổ thẳng từ chứng từ nguồn (dùng cho kho hóa đơn).
- `modules/items-garage/services/garage-line-item-resolver.service.ts` (`resolveLines`, `create: false`) và `helpers/garage-item-account.resolver.ts` (`resolveGarageItemAccounts`).
- `modules/cases-garage/helpers/native-case-debt.notify.ts`: mẫu port lười.
- `modules/einvoice-sync-finance/invoice-sync-hook.registry.ts`: điểm móc sau đồng bộ hóa đơn.
- `modules/inventory-movements-garage-ledger/`: mẫu module sổ (config, entity, controller) cho sổ kho hóa đơn; `stock-ledger-query.service.ts` của core cho truy vấn tồn và thẻ kho.
- `core/flows/posting/engines/posting-dimension.resolver.ts` và `journal-dimension-lookup.service.ts` (Đợt 1): giữ nguyên.
- Web: `core/inventory-movements` (bảng, `StockLedgerDrawer`, `StockVoucherDetailDrawer`), `core/goods-receipts/drawers/GoodsReceiptDrawer.tsx` (mẫu drawer phiếu có dòng), `GarageItemCodeField`.

### Security & Concurrency Checklist

- [ ] Endpoint mới có `@RequirePermissions` với hằng số trong `erp-resource.enum.ts`; thêm resource `garage_invoice_stock`.
- [ ] Đồng bộ phiếu xuất chạy trong transaction của lệnh phiếu dịch vụ (dòng phiếu đã khóa); unique index chặn hai phiếu xuất sống cho một phiếu dịch vụ.
- [ ] Ghi sổ kho đi qua engine (khóa `pessimistic_write` theo thứ tự mã hàng) ở cả hai sổ.
- [ ] Móc hóa đơn chạy sau commit, idempotent theo `invoice_item_id`; lỗi của móc không làm hỏng đồng bộ hóa đơn.
- [ ] DTO đủ `class-validator`; SQL của adapter dùng tham số, không nối chuỗi.
- [ ] Mutation mới đi qua audit layer chung; đối chiếu `erp-api-truth/references/security-baseline.md` khi báo xong.

### Rollback

- Chặng A: bỏ biến `GARAGE_CASE_STOCK_ISSUE_FROM` là tắt ngay, không cần deploy lại code. Phiếu xuất đã sinh hủy bằng chức năng hủy sẵn có (đảo sổ). Bút toán kho chờ duyệt xóa theo luồng hạch toán.
- Chặng B: gỡ đăng ký móc hóa đơn; sổ kho hóa đơn là bảng riêng, xóa được mà không ảnh hưởng kho thật.
- Schema: `migration:revert` từng chặng. Backup DB trước khi chạy migration ở staging và production (skill `db-migrate`).

## 📋 Task Breakdown 3 Cấp & DoD

Lịch dự kiến: Chặng A 2026-12-21 → 2026-12-27 (Phase 1–4), Chặng B 2026-12-28 → 2027-01-03 (Phase 5–8). Cycle chốt theo lịch Plane sau `OK`. Runner mặc định: Main Agent. Đường dẫn API tính từ `erp/erp-api/src/v2/`, web từ `erp/erp-web/src/v2/`. Trước mọi lệnh ghi DB: `SELECT current_database();` và báo tên DB.

### CHẶNG A: phiếu dịch vụ trừ kho thật và hạch toán giá vốn

### Phase 1: Database (erp-api)

- [x] **Task 1.1.1 (KINDU-5461): Cột chứng từ nguồn trên phiếu xuất kho**
  - **Phân hệ**: DB | **Ưu tiên**: P0 | **Plane**: `[garage-stock-flow] 1.1.1`
  - **Files**: `[MODIFY]` `modules/inventory-movements-garage-issues/entities/inventory-movements-garage-issue.entity.ts`
  - **DoD**: `sourceType`, `sourceId` nullable, có index. **Verification**: `bunx tsc --noEmit`
- [x] **Task 1.2.1 (KINDU-5462): Migration Chặng A**
  - **Files**: `[NEW]` `src/migrations/<timestamp>-garage-stock-issue-source.ts` + spec
  - **DoD**: `up()`/`down()` đối xứng, unique partial đúng bảng contract. **Verification**: `bunx jest src/migrations/<timestamp>-garage-stock-issue-source.spec.ts`, rồi `bun run migration:run` trên DB test

- [x] **Task 1.2.2 (KINDU-5505, phát sinh): Migration mở CHECK `source_type` của `journal_entries_finance` cho `STOCK_ISSUE`**
  - **Files**: `[NEW]` `src/migrations/20261220121000-journal-entry-stock-issue-source.ts` + spec
  - **Lý do**: ràng buộc `CHK_journal_entries_finance_source_type` chặn loại nguồn mới. **Verification**: spec migration, `migration:run` trên `erp_demo`

### Phase 2: API Backend (erp-api)

- [x] **Task 2.1.1 (KINDU-5463): DTO phiếu xuất trả nguồn và lý do chờ**
  - **Files**: `[MODIFY]` DTO response và query trong `modules/inventory-movements-garage-issues/dto/`
  - **DoD**: `sourceType`, `sourceId`, `sourceCode`, `pendingReason`; filter `sourceId`; client không ghi được nguồn. **Verification**: `bunx tsc --noEmit`
- [x] **Task 2.2.1 (KINDU-5464): Planner thuần gộp dòng phụ tùng của phiếu**
  - **Files**: `[NEW]` `modules/inventory-movements-garage-issues/helpers/case-stock-issue.planner.ts` + spec
  - **DoD**: nhận trạng thái phiếu, dòng, phiếu xuất hiện có, ngày bật; trả `NONE`/`CREATE`/`REPLACE`/`CANCEL` và dòng gộp theo mã; bỏ dòng `DV`, `CK`, không mã, số lượng ≤ 0. **Verification**: `bunx jest src/v2/modules/inventory-movements-garage-issues/helpers/case-stock-issue.planner.spec.ts`
- [x] **Task 2.2.2 (KINDU-5465): Service đồng bộ phiếu xuất theo phiếu dịch vụ**
  - **Files**: `[NEW]` `modules/inventory-movements-garage-issues/services/garage-case-stock-issue.service.ts` + spec
  - **DoD**: `syncCase` idempotent; tạo nháp rồi thử ghi sổ; thiếu tồn hoặc thiếu mã thì giữ nháp và ghi `pendingReason`; `REPLACE` và `CANCEL` đảo sổ qua `transition`. **Verification**: `bunx jest src/v2/modules/inventory-movements-garage-issues/services/garage-case-stock-issue.service.spec.ts`
- [x] **Task 2.2.3 (KINDU-5466): Query phiếu xuất theo nguồn và đăng ký provider**
  - **Files**: `[MODIFY]` `modules/inventory-movements-garage-issues/services/inventory-movements-garage-issue-query.service.ts`, `inventory-movements-garage-issues.module.ts`
  - **DoD**: lọc `sourceId`, trả `sourceCode` (mã phiếu dịch vụ); module export token port. **Verification**: `bunx jest --findRelatedTests src/v2/modules/inventory-movements-garage-issues/services/inventory-movements-garage-issue-query.service.ts`
- [x] **Task 2.2.4 (KINDU-5513, phát sinh): Facade phiếu xuất trả nguồn, phát sự kiện kho, chặn sửa tay phiếu có nguồn**
  - **Files**: `[MODIFY]` `modules/inventory-movements-garage-issues/inventory-movements-garage-issues.service.ts` + spec, controller
  - **Verification**: `bunx jest src/v2/modules/inventory-movements-garage-issues`

- [x] **Task 2.3.1 (KINDU-5467): Port lười và móc vào đổi trạng thái phiếu**
  - **Files**: `[NEW]` `modules/cases-garage/helpers/case-stock-issue.notify.ts` + spec; `[MODIFY]` `modules/cases-garage/services/case-command.service.ts` (320 dòng, ngưỡng 500) + spec
  - **DoD**: gọi port trong transaction của `updateStatus`; không có provider hoặc chưa đặt ngày bật thì không làm gì. **Verification**: `bunx jest src/v2/modules/cases-garage/services/case-command.service.spec.ts -t "stock"`
- [x] **Task 2.3.2 (KINDU-5468): Móc vào sửa dòng và trả `stockIssue` ở chi tiết phiếu**
  - **Files**: `[MODIFY]` `modules/cases-garage/services/case-line-command.service.ts` + spec, `services/case-detail-query.service.ts` (và response DTO)
  - **DoD**: sửa dòng khi Đang sửa gọi port; chi tiết phiếu có `stockIssue`. **Verification**: `bunx jest --findRelatedTests src/v2/modules/cases-garage/services/case-line-command.service.ts`
- [x] **Task 2.4.1 (KINDU-5469): Contract hạch toán: scope `STOCK`, nguồn `STOCK_ISSUE`, dòng dựng sẵn**
  - **Files**: `[MODIFY]` `core/flows/posting/contracts/posting-flow-core.contract.ts`, `core/platform/flow-events/contracts/flow-events.contract.ts`
  - **DoD**: `PostingSource.lines?`; `DocumentScope` có kho; cảnh báo `ITEM_ACCOUNT_MISSING`. **Verification**: `bunx tsc --noEmit`
- [x] **Task 2.4.2 (KINDU-5470): Engine dùng dòng dựng sẵn; bỏ hard-code scope ↔ loại nguồn**
  - **Files**: `[MODIFY]` `core/flows/posting/engines/posting.engine.ts` + spec, `core/flows/posting/services/abstract-posting-flow.service.ts` + spec
  - **DoD**: nguồn có `lines` thì không tra quy tắc; nguồn không có `lines` cho kết quả y như trước (spec cũ giữ nguyên); ánh xạ scope bằng bảng tra. **Verification**: `bunx jest src/v2/core/flows/posting`
- [x] **Task 2.4.3 (KINDU-5471): Adapter nguồn phiếu xuất kho**
  - **Files**: `[NEW]` `modules/posting-flow-finance/adapters/stock-issue-posting-source.adapter.ts` + spec
  - **DoD**: chỉ phiếu `POSTED` có nguồn phiếu dịch vụ; tài khoản qua `resolveGarageItemAccounts`; gộp theo cặp tài khoản; `invoiceFlag` theo liên kết hóa đơn bán ra; `branchIds` theo phiếu; thiếu tài khoản trả cảnh báo. **Verification**: `bunx jest src/v2/modules/posting-flow-finance/adapters/stock-issue-posting-source.adapter.spec.ts`
- [x] **Task 2.4.4 (KINDU-5472): Đăng ký adapter vào luồng hạch toán**
  - **Files**: `[MODIFY]` `modules/posting-flow-finance/posting-flow-finance.module.ts`, `services/posting-flow.service.ts` + spec
  - **DoD**: `sources` có adapter kho; đăng ký lắng nghe `DOCUMENT_CHANGED` của kho. **Verification**: `bunx jest --findRelatedTests src/v2/modules/posting-flow-finance/services/posting-flow.service.ts`
- [x] **Task 2.4.5 (KINDU-5473): Phát sự kiện khi phiếu xuất ghi sổ, hủy và khi liên kết hóa đơn**
  - **Files**: `[MODIFY]` `modules/inventory-movements-garage-issues/services/garage-case-stock-issue.service.ts`, `modules/cases-garage/services/case-linked-invoice-command.service.ts` + spec
  - **DoD**: sự kiện phát sau commit; liên kết hoặc gỡ hóa đơn bán ra làm bút toán kho chờ duyệt stale. **Verification**: `bunx jest --findRelatedTests src/v2/modules/cases-garage/services/case-linked-invoice-command.service.ts`

### Phase 3: Web (erp-web)

- [x] **Task 3.1.1 (KINDU-5474): API client và domain phiếu xuất thêm nguồn, lý do chờ và lệnh ghi**
  - **Files**: `[MODIFY]` `modules/inventory-movements-garage/api/garageStockApi.ts` + test, domain trong `core/inventory-movements/domain/`
  - **Verification**: `bunx vitest related <file> --run`
- [x] **Task 3.2.1 (KINDU-5475): Form dòng phiếu xuất kho**
  - **Files**: `[NEW]` `core/inventory-movements/components/organisms/stock-issue-form/` (form sections, stories, test)
  - **DoD**: dùng `GarageItemCodeField` qua context, V2 atom, i18n VI/EN, dưới 180 dòng. **Verification**: `bunx vitest related <file> --run`
- [x] **Task 3.2.2 (KINDU-5476): Drawer phiếu xuất: tạo, sửa nháp, ghi sổ, hủy**
  - **Files**: `[NEW]` `core/inventory-movements/drawers/StockIssueDrawer.tsx`, `StockIssueDrawer.hook.ts` (+ test, stories); `[MODIFY]` `modules/inventory-movements-garage/pages/GarageStockVouchersPage.hook.ts`
  - **DoD**: theo `/standardize-drawer`; chế độ xem dùng `V2DrawerRowList`; hủy có `V2ConfirmModal`; phiếu có nguồn hiện mã phiếu dịch vụ và lý do chờ. **Verification**: `bunx vitest related <file> --run`
- [x] **Task 3.3.1 (KINDU-5477): Phiếu dịch vụ hiện phiếu xuất kho liên kết**
  - **Files**: `[MODIFY]` panel trong `modules/cases-garage/drawers/GarageCaseDetailDrawer.panels.tsx` và DTO chi tiết phiếu (1–2 file) + test
  - **DoD**: hiện số phiếu xuất, trạng thái, lý do chờ; bấm mở drawer phiếu xuất. **Verification**: `bunx vitest related <file> --run`

### Phase 4: QC Chặng A

- [x] **Task 4.1.1 (KINDU-5478): Smoke API phiếu dịch vụ → phiếu xuất → bút toán**
  - **Files**: `[NEW]` `erp/erp-api/test/smoke/garage-stock-flow.smoke.mjs`
  - **DoD**: trên DB test, dữ liệu tạm tự dọn: nhập tồn, phiếu sang Đang sửa, kiểm phiếu xuất ghi sổ và tồn giảm; trường hợp thiếu tồn ở nháp; hủy phiếu hoàn kho; bút toán có Nợ giá vốn / Có hàng tồn. **Verification**: skill `erp-e2e-api-smoke`
- [x] **Task 4.2.1 (KINDU-5479): E2E web bằng tài khoản `ai-test-*`**
  - **Files**: `[NEW]` `erp/erp-web/e2e/garage-stock-flow.e2e.mjs`
  - **DoD**: đổi trạng thái phiếu trên UI, thấy phiếu xuất liên kết; ghi sổ phiếu chờ trên `/garage-stock-vouchers`. **Verification**: skill `erp-e2e-playwright`
- [x] **Task 4.3.1 (KINDU-5480): Module Skill và audit Chặng A**
  - **Files**: `[MODIFY]` SKILL của `inventory-movements-core`, `cases-garage`, `posting-flow-finance`, `items-garage` (api và web)
  - **DoD**: `/sync-agents`, `validate-agent-system.sh` đạt; `/erp-local-changes-audit` hai repo đạt. AFFiNE: ghi rõ có hay không note tương ứng.
- [x] **Task 4.3.2 (KINDU-5520, phát sinh): Sửa finding của review bổ sung**
  - **Files**: `[MODIFY]` planner, `garage-case-stock-issue.service.ts`, facade phiếu xuất, `case-revert.service.ts`, `cases-garage.service.ts` (+ spec); web `domain/stockIssue.ts`, `useStockIssueMutations.ts`, `StockIssueDrawer.hook.ts`, `StockIssueLinesTable.cells.tsx`, `GarageCaseStockIssuePanel.tsx` (+ test); smoke và E2E
  - **DoD**: thay phiếu đã ghi sổ thì hoàn kho trước khi kiểm tồn; trùng số phiếu thử lại trong savepoint; phiếu nháp chờ được ghi sổ lại (`RETRY`); phiếu có nguồn không hủy, xóa tay (400, web ẩn nút); phiếu Hoàn thành giữ nguyên phiếu xuất đã ghi sổ; revert theo KGara gọi khớp kho; panel phiếu dịch vụ tải lại sau lệnh phiếu xuất; số lượng 3 số lẻ; ngày phiếu theo giờ máy. **Verification**: jest `inventory-movements-garage-issues` + `cases-garage`, vitest liên quan, smoke, E2E
- [x] **Task 4.4.1 (KINDU-5481): Final Gate Chặng A và cổng dừng**
  - **DoD**: commit từng repo → `git pull --rebase github-industries erp-master` → push → CI xanh. Chỉ commit và push khi anh yêu cầu. Báo kết quả, chờ anh xác nhận trước khi sang Chặng B.

### CHẶNG B: kho hóa đơn và danh mục xuất hóa đơn

### Phase 5: Database (erp-api)

- [x] **Task 5.1.1 (KINDU-5482): Module sổ kho hóa đơn (entity và config)**
  - **Files**: `[NEW]` `modules/inventory-movements-garage-invoice-ledger/` sinh bằng plop `api-thin-module` theo mẫu `inventory-movements-garage-ledger` (config scope `GARAGE_INVOICE`, ba entity); `[MODIFY]` `src/db/data-source.ts`, `src/app.module.ts`
  - **DoD**: ba bảng riêng, không đụng sổ `GARAGE`. **Verification**: `bunx tsc --noEmit`
- [x] **Task 5.1.2 (KINDU-5483): Entity liên kết dòng hóa đơn và tên đã học**
  - **Files**: `[NEW]` `modules/inventory-movements-garage-invoice-ledger/entities/invoice-item-link-garage.entity.ts`, `item-invoice-alias-garage.entity.ts`
  - **Verification**: `bunx tsc --noEmit`
- [x] **Task 5.2.1 (KINDU-5484): Migration Chặng B**
  - **Files**: `[NEW]` `src/migrations/<timestamp>-garage-invoice-stock.ts` + spec
  - **DoD**: năm bảng, index và unique đúng bảng contract. **Verification**: `bunx jest src/migrations/<timestamp>-garage-invoice-stock.spec.ts`, rồi `bun run migration:run` trên DB test

### Phase 6: API Backend (erp-api)

- [x] **Task 6.1.1 (KINDU-5485): DTO danh mục, liên kết và ghép tay; resource RBAC**
  - **Files**: `[NEW]` `modules/inventory-movements-garage-invoice-ledger/dto/invoice-stock.dto.ts`; `[MODIFY]` `core/platform/rbac/enums/erp-resource.enum.ts`
  - **Verification**: `bunx tsc --noEmit`
- [x] **Task 6.2.1 (KINDU-5486): Ghép dòng hóa đơn với mã hàng**
  - **Files**: `[NEW]` `modules/inventory-movements-garage-invoice-ledger/services/invoice-item-match.service.ts` + spec
  - **DoD**: ghép theo `item_code` trùng danh mục, rồi theo tên đã học (chuẩn hóa như `name_normalized`); ghép tay lưu tên đã học; dòng dịch vụ đánh `IGNORED`. **Verification**: `bunx jest src/v2/modules/inventory-movements-garage-invoice-ledger/services/invoice-item-match.service.spec.ts`
- [x] **Task 6.2.2 (KINDU-5487): Planner thuần cho biến động kho hóa đơn**
  - **Files**: `[NEW]` `modules/inventory-movements-garage-invoice-ledger/helpers/invoice-stock.planner.ts` + spec
  - **DoD**: từ hóa đơn và liên kết trả dòng `IN`/`OUT` gộp theo mã, hoặc lệnh đảo khi hóa đơn hủy hay bị thay thế. **Verification**: `bunx jest src/v2/modules/inventory-movements-garage-invoice-ledger/helpers/invoice-stock.planner.spec.ts`
- [x] **Task 6.2.3 (KINDU-5488): Service ghi sổ kho hóa đơn và móc sau đồng bộ**
  - **Files**: `[NEW]` `modules/inventory-movements-garage-invoice-ledger/services/garage-invoice-stock.service.ts` + spec; `[MODIFY]` module (đăng ký vào `InvoiceSyncHookRegistry`)
  - **DoD**: idempotent theo hóa đơn; hóa đơn bán thiếu tồn thì đánh `SHORT`, không ném lỗi ra móc; ghép tay xong ghi sổ ngay. **Verification**: `bunx jest src/v2/modules/inventory-movements-garage-invoice-ledger/services/garage-invoice-stock.service.spec.ts`
- [x] **Task 6.3.1 (KINDU-5489): Controller liên kết dòng hóa đơn**
  - **Files**: `[NEW]` `modules/inventory-movements-garage-invoice-ledger/controllers/invoice-item-link.controller.ts` + spec
  - **DoD**: `GET links`, `PATCH links/:id`, `@RequirePermissions`, trả DTO, list `{ items, pagination }`. **Verification**: `bunx jest --findRelatedTests <controller>`
- [x] **Task 6.3.2 (KINDU-5490): Controller danh mục xuất hóa đơn**
  - **Files**: `[NEW]` `modules/inventory-movements-garage-invoice-ledger/controllers/invoice-ledger.controller.ts` + spec, `services/invoice-ledger-query.service.ts` + spec
  - **DoD**: `balances` (kèm `realQtyOnHand` từ sổ `GARAGE`), `transactions`, `stats`; dùng lại `stock-ledger-query.service.ts`. **Verification**: `bunx jest --findRelatedTests <controller>`

### Phase 7: Web (erp-web)

- [x] **Task 7.1.1 (KINDU-5491): API client kho hóa đơn và liên kết dòng hóa đơn**
  - **Files**: `[NEW]` `modules/inventory-movements-garage/api/garageInvoiceStockApi.ts` + test
  - **Verification**: `bunx vitest related <file> --run`
- [x] **Task 7.2.1 (KINDU-5492): Tab "Kho hóa đơn" trên trang tồn kho**
  - **Files**: `[MODIFY]` `modules/inventory-movements-garage/pages/GarageStockBalancesPage.tsx`, `GarageStockBalancesPage.tabs.ts` + test
  - **DoD**: theo `/standardize-table`; cột tồn hóa đơn, tồn thật, chênh lệch; mở thẻ kho hóa đơn bằng `StockLedgerDrawer`. **Verification**: `bunx vitest related <file> --run`
- [x] **Task 7.2.2 (KINDU-5493): Tab "Dòng hóa đơn chờ ghép" và ghép tay**
  - **Files**: `[NEW]` cột bảng và modal ghép trong `core/inventory-movements/components/organisms/invoice-item-link-table/` (+ test, stories); `[MODIFY]` `GarageStockBalancesPage.tabs.ts`
  - **DoD**: chọn mã hàng bằng `GarageItemCodeField`, bỏ qua dòng có xác nhận. **Verification**: `bunx vitest related <file> --run`

### Phase 8: QC Chặng B

- [x] **Task 8.1.1 (KINDU-5494): Smoke API kho hóa đơn**
  - **Files**: `[MODIFY]` `erp/erp-api/test/smoke/garage-stock-flow.smoke.mjs`
  - **DoD**: hóa đơn mua tăng tồn hóa đơn, hóa đơn bán giảm, dòng chờ ghép tay rồi vào sổ, tồn thật không đổi. **Verification**: skill `erp-e2e-api-smoke`
- [x] **Task 8.2.1 (KINDU-5495): E2E web kho hóa đơn**
  - **Files**: `[MODIFY]` `erp/erp-web/e2e/garage-stock-flow.e2e.mjs`
  - **DoD**: thấy tab kho hóa đơn, ghép một dòng chờ trên UI. **Verification**: skill `erp-e2e-playwright`
- [x] **Task 8.3.1 (KINDU-5496): Module Skill mới và audit Chặng B**
  - **Files**: `[NEW]` SKILL `inventory-movements-garage-invoice-ledger` (api), `[MODIFY]` SKILL `inventory-movements-garage` (web), `einvoice-sync-finance`
  - **DoD**: `/sync-agents` và validate đạt; `/erp-local-changes-audit` hai repo đạt; ghi rõ tình trạng note AFFiNE.
- [x] **Task 8.3.2 (KINDU-5523, phát sinh): Sửa finding review kho hóa đơn**
  - **Files**: `[MODIFY]` `helpers/invoice-stock.planner.ts`, `services/garage-invoice-stock.service.ts`, `services/invoice-item-match.service.ts`, `services/garage-invoice-stock-hook.registrar.ts` (+ spec), `test/smoke/garage-invoice-stock.smoke.mjs`
  - **DoD**: đối chiếu lại dòng hóa đơn đã ghi sổ; tắt công tắc không đảo sổ cũ; hook quét hóa đơn lệch sổ; mã ngừng dùng không kẹt hóa đơn; đưa về chờ ghép thì tự ghép lại được; rescan theo lô. **Verification**: jest module (68 test), smoke `garage-invoice-stock` 24/24, E2E `garage-invoice-stock` 14/14
- [x] **Task 8.4.1 (KINDU-5497): Final Gate Chặng B**
  - **DoD**: commit từng repo → rebase → push → CI xanh. Chỉ commit và push khi anh yêu cầu.

### Story 3 (KINDU-5538): E2E ba kịch bản và hướng dẫn có hình

- [x] **Task 12.1.1 (KINDU-5539): Khảo sát thao tác UI từng bước**
  - Kết quả: phiếu "Nhập mua hàng" bắt buộc chọn đơn mua đã phát hành; hóa đơn không có màn nhập tay. Mã hàng, đơn mua, phiếu dịch vụ, hóa đơn dựng qua API.
- [x] **Task 12.2.1 (KINDU-5540): Script E2E ba kịch bản**
  - **Files**: `[NEW]` `erp/erp-web/e2e/garage-stock-scenarios.e2e.mjs`; `[MODIFY]` `erp/erp-web/package.json` (`e2e:garage-stock-scenarios`)
  - **Verification**: `bun run e2e:garage-stock-scenarios` 20/20 PASS trên `erp_demo` (2026-12-20). Bút toán giá vốn: K1 300.000 Y=0, K2 600.000 Y=1, K3 160.000 Y=1.
- [x] **Task 12.3.1 (KINDU-5541): Tài liệu hướng dẫn có hình**
  - **Files**: `erp/erp-web/e2e/.artifacts/garage-stock-guide/HUONG-DAN-KHO-GARAGE.md` và 38 ảnh (thư mục bị gitignore, chỉ nằm ở máy chạy).
- [x] **Task 12.4.1 (KINDU-5542): Skill E2E, sync-agents, audit**
  - **Files**: `[MODIFY]` `erp/erp-web/.agents/skills/erp-e2e-playwright/SKILL.md`

## Verification tổng

1. Spec thu hẹp từng task; không chạy full jest/vitest ở task nhỏ.
2. Migration: `SELECT current_database();` trước khi chạy, thử `migration:revert` trên DB test.
3. Smoke API và E2E web cho từng chặng trên môi trường local (API theo `PORT` trong `.env`, tài khoản `ai-test-*`, dữ liệu tạm tự dọn).
4. Đối chiếu DB sau smoke: `garage_stock_transactions` có dòng `ISSUE` theo `document_id` phiếu xuất; `journal_entries_finance` có `source_type = 'STOCK_ISSUE'`; Chặng B: `garage_invoice_stock_transactions` theo `document_id` hóa đơn.
5. Hồi quy: spec cũ của `posting.engine` và `abstract-posting-flow.service` giữ nguyên kết quả; khi chưa đặt ngày bật, spec `case-command.service` hiện có không đổi.
6. CI GitHub xanh ở cả hai repo sau mỗi chặng.

## 🧩 Quyết định phát sinh ở Chặng B (2026-12-20)

- Thêm công tắc env `GARAGE_INVOICE_STOCK_FROM` (ngày ISO), cùng kiểu với `GARAGE_CASE_STOCK_ISSUE_FROM`. Chưa đặt thì hook không chạy và không ghi sổ kho hóa đơn; ghép dòng vẫn được, dừng ở `MATCHED`.
- Không tạo sẵn liên kết cho mọi dòng hóa đơn: dòng chưa có bản ghi coi là `PENDING`. `GET links` mặc định `scope=garage` (chỉ hóa đơn đã có dòng ghép mã), `scope=all` để tìm mọi hóa đơn.
- Mã trên dòng hóa đơn (`finance_invoice_items.item_code`) là mã phân loại do phân hệ hóa đơn gán (`PT-CHUNG`, `DV-SUACHUA`…), không phải mã hàng. Tự ghép thực tế dựa vào tên đã học sau lần ghép tay đầu; nhánh trùng mã giữ lại nhưng hiếm khi trúng.
- Ghi sổ theo từng dòng hóa đơn (`documentType = 'GARAGE_INVOICE_LINE'`, `documentId = posting_id`), không gộp theo mã như plan, vì ghép tay và đảo sổ làm theo dòng. Bảng liên kết thêm cột `posting_id`, `updated_by`.
- Thêm `POST links/rescan` (ngoài contract): quét lại theo khoảng ngày sau khi học thêm tên hoặc bật tính năng cho hóa đơn cũ. `GET links` nhận `status` nhiều giá trị cách nhau dấu phẩy; `PATCH links/:id` dùng id dòng hóa đơn.
- Kho hóa đơn không tách chi nhánh. Hóa đơn điều chỉnh không ghi sổ. Đảo hóa đơn mua khi hàng đã bán hết thì giữ `POSTED` kèm ghi chú.
- Dòng dịch vụ không tự đánh `IGNORED` như DoD 6.2.1: không có cờ dịch vụ đáng tin trên dòng hóa đơn, nên để người dùng bỏ qua tay và dùng `scope=garage` để giảm nhiễu.
- Smoke và E2E Chặng B là file riêng (`garage-invoice-stock.smoke.mjs`, `garage-invoice-stock.e2e.mjs`) thay vì nối vào file Chặng A, vì cần biến env và dữ liệu dọn khác.
- Sau review bổ sung (8.3.2): mỗi lần khớp sổ đối chiếu liên kết với dòng hóa đơn hiện có (dòng tạo lại thì chuyển liên kết, dòng mất thì đảo, số lượng đổi thì đảo rồi ghi lại); tắt công tắc hoặc dời ngày bật không đảo sổ cũ; hook và rescan quét thêm hóa đơn lệch sổ; `ignored:false` xóa bản ghi liên kết. Số lượng 3 số lẻ là giới hạn chung của sổ kho, giữ nguyên.
- Web: hai tab mới nằm trên trang `/garage-stock-balances`; nút "Quét lại" quét 31 ngày gần nhất.

## ⏸️ Session Checkpoint

- **Plane**: module `garage-stock-flow`; Story Chặng A KINDU-5459 (Done); Story Chặng B KINDU-5460 (In Progress), task KINDU-5482 … KINDU-5497 và KINDU-5523 (8.3.2).
- **Active Task**: `None`. Đợt 2 xong: Chặng B đã commit, push, CI xanh và deploy demo 2026-12-20 (erp-api `f8c252c8`, erp-web `1013b351`); Story KINDU-5460 Done.
- **Tiến độ chi tiết** (2026-12-20): Phase 5–7 và 8.1.1 → 8.3.2 xong, chưa commit ở cả hai repo.
  - DB test là `erp_demo`; migration `20261220150000` đã áp ở đó, đã thử `migration:revert` rồi chạy lại (5 bảng và quyền dựng lại đủ).
  - Kiểm tra lần chạy 2026-12-20: `tsc`, eslint, prettier hai repo sạch; jest module kho hóa đơn 68 test PASS; vitest `core/inventory-movements` + `modules/inventory-movements-garage` 32 file / 123 test PASS; smoke `garage-invoice-stock` 24/24; smoke `garage-stock-flow` 32/32 (hồi quy, chạy trước 8.3.2); E2E `garage-invoice-stock` 14/14; E2E `garage-stock-flow` PASS (hồi quy).
  - Finding 7 của review Chặng A vẫn chưa sửa (lỗi hiếm trong đường kho làm lệnh phiếu dịch vụ trả lỗi, bấm lại là được).
  - Môi trường nào muốn chạy kho hóa đơn phải đặt `GARAGE_INVOICE_STOCK_FROM`; demo chưa đặt.
  - AFFiNE không có note tương ứng với module này.
  - Story 3 (KINDU-5538, 2026-12-20): E2E `garage-stock-scenarios` 20/20 PASS trên cặp server tạm (ngày bật `2026-01-01`), kèm hướng dẫn có hình. Chưa commit: plan này, ba file E2E, `package.json` và skill `erp-e2e-playwright` của erp-web.
- **Hành động tiếp theo khi Resume**: bản demo đã deploy chưa có `GARAGE_CASE_STOCK_ISSUE_FROM` / `GARAGE_INVOICE_STOCK_FROM` (nằm trong secret `ERP_MASTER_API_ENV`, anh tự thêm); bản dev local đã đặt `2026-12-21`. Chờ anh chốt 3 Open Questions và lịch xuống staging/production.
