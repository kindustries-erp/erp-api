---
name: posting-flow-finance
description: Điều phối hạch toán V2 - adapter hóa đơn và dòng tiền, sync, duyệt, từ chối, hủy. API /api/v2/posting-flow-finance trên v2/core/flows/posting.
---

# Điều phối hạch toán (API)

- Lõi `src/v2/core/flows/posting/`: hợp đồng, engine thuần, `AbstractPostingFlowService`. Không có bảng.
- Module `src/v2/modules/posting-flow-finance/`: adapter nguồn và controller.
- Mọi lệnh ghi bắt buộc header `Idempotency-Key`, nhận thêm `dryRun?`, `note?` và trả `FlowResult` (`core/flows/base`); lỗi là 400 `{message, issues}`.
- `POST sync {scope: INVOICE|CASHFLOW|STOCK, dateFrom, dateTo, ids?}`: chạy lại không nhân đôi, tối đa 500 chứng từ; `data` là số đếm.
- `POST approve {ids, acceptStale?}`: `data` là `[{id, ok, entryNo}]`; `POST reject/:id`, `POST cancel/:id` (`note` là lý do, cancel dùng quyền approve): `data` là `{id, status}`.
- Lệnh cả lô chạy một transaction, mỗi chứng từ một savepoint: chứng từ lỗi thành `issues` mức `warning` (mã ở `PostingIssueCode`), chứng từ khác vẫn ghi.
- Nguồn đổi: bút toán chờ duyệt chưa sửa tay thì dựng lại; đã sửa tay hoặc đã ghi sổ thì chỉ đánh dấu `isStale`.
- Thiếu quy tắc vẫn tạo bút toán bằng tài khoản tạm `T000x`; còn tài khoản tạm thì không duyệt được.
- Thêm nguồn mới (kho): viết adapter theo hợp đồng nguồn, đăng ký vào service, không đổi engine.
- Tự hạch toán sau này: gọi `sync` từ sự kiện sau commit hoặc job.
- Nghe `DOCUMENT_CHANGED` trên `FlowEventBus` rồi gọi `refreshQuietly`; module khác phát sự kiện, không gọi thẳng `PostingFlowService`.
- Hóa đơn (scope `INVOICE`, KINDU-6071): trước `refreshQuietly` chạy `createMissingQuietly` (`sync('INVOICE', { ids })`), nên hóa đơn mua và bán lưu xong là có bút toán `PENDING`, không cần bấm đồng bộ. Nơi phát sự kiện: `InvoicesFinanceService` (`create`, `update`, đổi hàng loạt qua `publishChanged`), `EinvoiceInvoiceStore.upsertListItem` / `applyDetail` và `EinvoiceXmlInvoiceStore.upsertFromXml` (sau khi transaction xong, chỉ khi có thay đổi). Hóa đơn có từ trước không tự chạy lại; muốn có bút toán thì bấm đồng bộ theo khoảng ngày như cũ.
- `refresh(scope, ids)`: dựng lại bút toán chờ duyệt khi chứng từ đổi phân loại, chiều hoặc số tiền; không tạo mới, lỗi không làm hỏng lệnh lưu.
- Sổ cũ `erp_journal_entries` không nhận thêm hay sửa bút toán (chốt 2026-12-14); chỉ xem và gỡ. Bút toán mới nằm ở sổ V2 (`posting-flow-finance`). Cửa ghi cũ trả 409 qua `accounting-core/helpers/legacy-posting.helper.ts`; `legacy-posting-boundary.spec.ts` chặn code ghi lại.
- Dòng tiền: `settlements` (hóa đơn đã cấn của dòng) đọc từ sổ cấn trừ V2 `finance_netoff_allocations`, mỗi cặp dòng tiền ↔ hóa đơn một dòng (`CashflowPostingSourceAdapter`). Không đọc bảng cấn trừ V1.

## Chiều chi nhánh và hóa đơn (2026-12-20, KINDU-5375/5376)

- Nguồn mang `invoiceFlag`: hóa đơn luôn 1; phiếu thu chi theo `has_invoice` (`null` giữ `null`). Dòng cấn công nợ vào hóa đơn luôn 1, dòng theo quy tắc lấy cờ của nguồn.
- Sau `splitLinesByBranch`, `JournalDimensionLookupService.resolve` đổi tài khoản gốc đã tách sang con theo `(gốc, chi nhánh, cờ)`. Thiếu con, thiếu chi nhánh hoặc thiếu cờ: giữ tài khoản gốc, thêm cảnh báo `CHILD_ACCOUNT_MISSING`, flow từ chối duyệt.
- Fingerprint chỉ thêm chi nhánh và cờ khi bút toán dính tài khoản tách (`touchesSplitAccount`); chứng từ khác giữ fingerprint cũ. Quy tắc hạch toán vẫn trỏ tài khoản gốc.

## Bút toán giá vốn từ phiếu xuất kho (2026-12-20, module Plane `garage-stock-flow`, KINDU-5459)

- Scope `STOCK`, loại nguồn `STOCK_ISSUE` (CHECK `source_type` của `journal_entries_finance` mở rộng ở migration `20261220121000`). Ánh xạ scope ↔ loại nguồn nằm ở bảng tra trong `posting-flow-core.contract.ts` (`POSTING_SCOPE_OF_SOURCE`, `POSTING_LOAD_SOURCE_TYPE`), không còn hard-code trong `abstract-posting-flow.service.ts`.
- `PostingSource.lines?` là dòng dựng sẵn (tài khoản, bên, số tiền); có `lines` thì engine dùng thẳng, không tra quy tắc, và fingerprint tính cả dòng. `PostingSource.warnings?` đi kèm bút toán. Nguồn không có `lines` cho kết quả như trước.
- (Đã thay bằng `StockPostingSourceAdapter`, xem mục cuối) phiếu xuất `POSTED` có `source_type = 'GARAGE_CASE'`; Nợ giá vốn / Có hàng tồn, gộp theo tài khoản qua `resolveGarageItemAccounts`; số tiền là `amount` của dòng phiếu xuất (giá vốn bình quân lúc ghi sổ). `branchIds` theo phiếu dịch vụ; `invoiceFlag` = 1 khi phiếu có liên kết hóa đơn bán ra (`case_invoice_links_garage.link_type = 'OUT'`), ngược lại 0.
- Mã hàng thiếu tài khoản: dòng rơi vào tài khoản tạm, kèm cảnh báo `ITEM_ACCOUNT_MISSING` nên không duyệt được.
- Khác hóa đơn và dòng tiền: bút toán kho chờ duyệt tự sinh khi có `DOCUMENT_CHANGED` scope `STOCK` (`syncStockQuietly` gọi `sync('STOCK', { ids })`), không cần bấm đồng bộ. Phiếu xuất bị hủy: bút toán `PENDING` bị từ chối kèm lý do, bút toán `POSTED` thành stale. Bút toán đã duyệt không bị viết lại.
- Quy tắc hạch toán không có scope `STOCK`: DTO quy tắc chỉ nhận `POSTING_RULE_SCOPES` (`INVOICE`, `CASHFLOW`).

## Bút toán garage theo chi nhánh và hóa đơn (2026-12-20, module Plane `garage-stock-accounting`, KINDU-5558..5561)

Scope `STOCK` gồm năm loại nguồn, mỗi loại một adapter trong `adapters/stock/`, gom qua `StockPostingSourceAdapter`:

| Nguồn | Nợ | Có |
| :--- | :--- | :--- |
| `GOODS_RECEIPT`, dòng `has_invoice = false` | Hàng tồn (Y0) | 331 (Y0) |
| `GOODS_RECEIPT`, dòng có hóa đơn, từ mốc `GARAGE_INVOICE_ACCRUAL_FROM` | Hàng tồn (Y1) | 335 (Y1) |
| `STOCK_ISSUE` | Giá vốn (Y theo hóa đơn bán) | Hàng tồn (Y theo ngăn đã lấy) |
| `SERVICE_CASE`, phiếu hoàn thành không có hóa đơn bán | 131 (Y0) | Doanh thu (Y0), toàn bộ phải thu, không tách thuế |
| `SERVICE_CASE` có `wantsInvoice`, hoàn thành từ mốc, chưa có hóa đơn bán lúc hoàn thành | 131 (Y1) | 3387 (Y1) |
| `STOCK_RECEIPT`, `STOCK_ADJUSTMENT` | Hàng tồn (Y0) hoặc tài khoản tạm | Tài khoản tạm hoặc hàng tồn |

- Chưa bật mốc treo 335/3387 (hoặc phiếu trước mốc): phiếu nhập không có dòng "Không" thì không sinh bút toán, phần có hóa đơn chờ hóa đơn mua. Từ mốc: xem mục "Tài khoản treo chờ hóa đơn".
- Y đặt theo từng dòng (`PostingSourceLine.invoiceFlag`); dòng không có thì lấy của chứng từ.
- Hóa đơn bán còn hiệu lực dùng chung SQL `helpers/case-out-invoice.sql.ts`. Hóa đơn đổi (gắn, gỡ, hủy, xóa, thay thế) thì `syncInvoiceCases` dựng lại giá vốn và doanh thu của phiếu dịch vụ. Bút toán `SERVICE_CASE` và `GARAGE_PAYMENT` (`REVIVABLE_SOURCES`, KINDU-6514) chờ duyệt được gỡ hẳn (không từ chối) để sinh lại được khi bỏ hóa đơn hoặc gỡ sao kê; bút toán đã ghi sổ chỉ bị đánh dấu lệch, kế toán phải hủy trước.
- Hóa đơn: dòng đã ghép mã hàng garage dùng tài khoản của mã hàng, dòng khác theo quy tắc. Hóa đơn trống chi nhánh mà có dòng garage thì lấy chi nhánh garage mặc định; khác chi nhánh mặc định thì giữ nguyên và cảnh báo `BRANCH_MISMATCH`. Bút toán hóa đơn vẫn phải bấm tạo.
- Không duyệt được khi còn dòng ở tài khoản tổng hợp có tài khoản chi tiết (`PARENT_ACCOUNT`); quy tắc hạch toán cũng không nhận tài khoản tổng hợp. Tài khoản đã bật tách thì vẫn chọn tài khoản gốc.

## Vế tiền theo danh mục và chuyển giữa sổ (2026-12-22, KINDU-5930)

- Adapter dòng tiền điền `pinnedDimensions` cho vế tiền: TK gốc của danh mục, chi nhánh danh mục, Y theo `book_type`. Phần chưa cấn lấy Y theo `invoice_status` (bảng ở skill `cashflow-vouchers-management`), phần cấn hóa đơn luôn Y1.
- Journal command: `splitLinesByBranch` → `pinLineDimensions` → `balanceBooks` (`v2/core/flows/posting/engines/posting-book-balance.ts`) → `dimensions.resolve`. `balanceBooks` thêm dòng TK `1388` "Chuyển giữa sổ" cho từng (chi nhánh, Y) lệch. Không cân khi thiếu TK 1388, có dòng thiếu chi nhánh hoặc Y, hoặc tổng lệch (dòng chưa phân chi nhánh thì để kế toán phân trước, tránh 1388 mồ côi).
- Fingerprint thêm `pinnedDimensions` khi có, nên đổi Loại sổ hoặc chi nhánh danh mục thì sync dựng lại bút toán chưa khóa.

## Nguồn mua hàng Garage: nhận hàng dùng ngay và phiếu chi đơn mua (2026-12-23, KINDU-6071)

- Hai `source_type` mới thuộc scope `STOCK`, tự sinh bút toán `PENDING` chờ kế toán duyệt:
  - `PURCHASE_ACCEPTANCE` (`adapters/stock/procurement-acceptance-posting.adapter.ts`): mỗi dòng `proc_order_acceptances_garage` chưa hủy. Nợ tài khoản chi phí/giá vốn của mã hàng hoặc nhóm hàng (`accountsOfRow().cogsAccountId`) / Có 331. Thiếu tài khoản thì rơi tài khoản tạm kèm cảnh báo.
  - `GARAGE_PAYMENT` (`adapters/stock/garage-order-payment-posting.adapter.ts`): phiếu chi Garage `PAID` có `procurement_order_id` và chưa gắn dòng tiền kế toán. Nợ 331 / Có tiền mặt; phương thức khác tiền mặt thì vế Có là tài khoản tạm (chưa biết ngân hàng).
- Kích hoạt: `acceptServices` / `voidAcceptance` của đơn mua và mọi lần ghi phiếu thu chi Garage (`GarageDebtsFlowEventsService`) publish `DOCUMENT_CHANGED` scope `STOCK`.
- Cột `journal_entries_finance.source_type` là `varchar(20)`: tên nguồn mới không dài quá 20 ký tự (có spec chặn trong `stock-posting-source.adapter.spec.ts`). Thêm nguồn phải mở CHECK `CHK_journal_entries_finance_source_type` bằng migration.
- Đề nghị mua và đơn mua không sinh bút toán.
- Hóa đơn mua gắn đơn mua Garage (`proc_orders_garage.supplier_invoice_id`, KINDU-6071): `InvoicePostingSourceAdapter` đọc phần đã xác nhận nhận hàng chưa hủy của các đơn gắn hóa đơn (`ACCEPTED_SQL`, cùng số tiền và tài khoản chi phí với `PURCHASE_ACCEPTANCE`). `toInvoiceSource` đưa phần đó vào `itemLines` (Nợ chi phí thay cho tài khoản quy tắc, cờ hóa đơn 1) và thêm `extraLines` cờ hóa đơn 0: Có chi phí từng dòng, Nợ 331 tổng đã nhận. Kết quả: sổ có hóa đơn ghi đủ chi phí, thuế và 331; sổ không hóa đơn bị đảo đúng số đã ghi lúc nhận; tổng chi phí hai sổ bằng tiền trước thuế của hóa đơn, không ghi trùng. Chênh giá giữa hóa đơn và số đã nhận rơi vào tài khoản của quy tắc hóa đơn. Đơn khác chi nhánh với hóa đơn thì cảnh báo `BRANCH_MISMATCH`. `extraLines` (lõi `PostingSource`) phải tự cân và tham gia dấu vân tay, nên xác nhận hoặc hủy nhận sau đó làm bút toán chờ duyệt dựng lại (`acceptancesChanged` publish thêm scope `INVOICE`). Dòng Nhập kho có hóa đơn về sau chưa xử lý trùng với phiếu nhập kho (việc còn mở).

## Đối tượng trên bút toán (2026-12-24, KINDU-6175)

- `PostingSource.partnerId` do adapter điền: hóa đơn theo MST (bên bán khi `IN`, bên mua khi `OUT`), thu chi theo `partner_id`, nhập kho và nghiệm thu theo `supplier_id`, chi theo đơn mua Garage theo `partner_id` hoặc NCC của đơn, phiếu dịch vụ theo dòng phân hệ Garage của khách. SQL dùng chung: `helpers/posting-partner.sql.ts`.
- `JournalEntryCommandService` ghi `partner_id` lên bút toán và đóng dấu dòng 131/331 sau mỗi lần ghi dòng (kể cả sửa tay). Nguồn không có đối tượng thì để `NULL`.

## Dòng hóa đơn bù phiếu nhập không hóa đơn (2026-12-24, KINDU-6199)

- Phiếu nhập không hóa đơn đã ghi Nợ hàng tồn / Có 331 ở sổ Y=0. Khi một dòng hóa đơn thay thế bù cho dòng phiếu nhập đó (`invoice_item_links_garage.offset_posting_id` khác null), bút toán hóa đơn thêm vế đảo ở Y=0: Có hàng tồn, Nợ 331 theo `offset_qty × unit_cost` của phiếu nhập. Phần Y=1 của hóa đơn giữ nguyên theo quy tắc hóa đơn, thuế GTGT khấu trừ bình thường.
- `helpers/invoice-offset.mapper.ts` (`invoiceOffsetParts`) dựng `extraLines` và cảnh báo; `invoice-posting-source.adapter.ts` nạp phần bù bằng `OFFSETS_SQL`.
- Đối tượng theo dòng: `PostingPrebuiltLine.partnerId` và `PostingLine.partnerId` cho phép một dòng mang đối tượng khác đối tượng của bút toán. Bên xuất hóa đơn khác nhà cung cấp của phiếu nhập thì dòng Nợ 331 Y=0 mang nhà cung cấp của phiếu nhập, kèm cảnh báo `OFFSET_SUPPLIER_MISMATCH`. `journal-entry-lines.writer.ts` chỉ đóng dấu đối tượng bút toán lên dòng 131/331 chưa có đối tượng riêng.
- Giá trị dòng hóa đơn thấp hơn giá phiếu nhập được bù: cảnh báo `OFFSET_BELOW_RECEIPT`, phần chênh theo quy tắc hóa đơn như KINDU-6071.
- Sửa tay dòng bút toán hoặc đổi chi nhánh có thể làm mất đối tượng riêng của dòng; kiểm lại sau khi sửa.

## Bù phiếu nhập cho hàng đã xuất kho (2026-12-24, KINDU-6215)

- `OFFSETS_SQL` trả thêm `issued_amount` (`offset_issued_qty` × đơn giá phiếu nhập) và `paid` (đơn mua của phiếu nhập có phiếu chi `PAID`).
- `invoiceOffsetParts`: phần còn trong kho ghi Có hàng tồn Y=0 như cũ. Phần đã xuất ghi Có hàng tồn Y=1 ("Hàng đã xuất kho trước khi có hóa đơn") vì phiếu xuất đã ghi Có hàng tồn ở Y=0; Nợ 331 Y=0 vẫn đủ số. Hai sổ lệch đúng phần đã xuất, nguồn hóa đơn đặt `bookTransferAccountId` để `balanceBooks` thêm cặp dòng "Chuyển giữa sổ" (1388). Chỉ đặt khi có phần đã xuất, bút toán hóa đơn khác giữ nguyên dòng.
- Cảnh báo mới: `OFFSET_ISSUED` (có phần bù rơi vào hàng đã xuất), `OFFSET_RECEIPT_PAID` (phiếu nhập được bù đã trả tiền ở sổ không hóa đơn; kế toán tự chuyển, hệ thống không tự làm).

## Đồng bộ theo từng sổ (2026-12-25, KINDU-6226)

- `AbstractPostingFlowService.syncOne` gọi `journal.partition` rồi chạy máy trạng thái cũ cho từng phần (`syncPart`, tra bút toán theo sổ). Kết quả chung của chứng từ lấy mức đáng chú ý nhất (`created` > `updated` > `stale` > `rejected` > `unchanged`).
- Bút toán còn sống ở sổ không còn ứng với nguồn (ví dụ bút toán cũ trộn hai sổ): chờ duyệt chưa sửa tay thì `discard` rồi dựng lại theo sổ; đã ghi sổ hoặc đã sửa tay thì chỉ đánh dấu lệch nguồn và không dựng thêm, tránh ghi trùng.
- Bút toán cũ sổ null đã bị từ chối vẫn giữ hiệu lực từ chối cho các sổ tách ra từ nó khi nguồn không đổi.
- `retireInactive` xử lý mọi bút toán sống của chứng từ kho đã hủy (từ chối cái chờ duyệt, đánh dấu lệch cái đã ghi sổ).
- Smoke `garage-invoice-offset` có ca E3b: hóa đơn bù phiếu nhập sinh hai bút toán cặp, mỗi cái một sổ và tự cân.
- Sau audit (2026-12-25): chứng từ chỉ có một sổ thì bút toán cũ chưa có cờ sổ (`invoice_flag` null, tạo trước khi dòng có cờ) được dùng tiếp như bút toán của sổ đó, không bị coi là thừa hay lệch nguồn. `refresh` (chỉ làm mới) với chứng từ đã có bút toán sống thì làm đủ theo sổ: tạo sổ còn thiếu, bỏ bút toán chờ duyệt của sổ thừa. Phiếu dịch vụ hết hiệu lực: bút toán chờ duyệt luôn gỡ hẳn, kể cả khi bút toán cặp đã ghi sổ.

## Tài khoản treo chờ hóa đơn 335/3387 (2026-12-25, KINDU-6234)

- Bật bằng env `GARAGE_INVOICE_ACCRUAL_FROM` (`YYYY-MM-DD`, giờ Việt Nam); trống là tắt, chứng từ trước mốc giữ cách ghi cũ. TK treo lấy ở hồ sơ công ty (`purchase_accrual_account_id`, `sale_accrual_account_id`), trống thì 335 và 3387 (`PostingRuleReaderService.defaults`). Migration `20261225140000` tạo TK, bật tách theo chi nhánh và Y.
- Quy tắc nằm ở `helpers/pending-invoice-accrual.ts`.
- Bên mua: phiếu nhập từ mốc ghi Nợ hàng tồn / Có 335 cho dòng có hóa đơn. Hóa đơn mua từ mốc, hoặc hóa đơn trước mốc gắn đơn mua đã có phiếu nhập từ mốc, ghi Nợ 335 thay cho hàng tồn ở dòng đã ghép mã hàng garage. Số lượng nhập trước mốc (chưa treo) vẫn vào hàng tồn, tách theo mã hàng trong `purchaseAccrualParts`. Phần bù phiếu nhập không hóa đơn vẫn vào hàng tồn.
- Tiền hàng trên hóa đơn khác giá phiếu nhập: cảnh báo `ACCRUAL_PRICE_DIFF`, phần đã khớp với phiếu nhập thì chênh lệch vào giá vốn, 335 về 0 (xem mục KINDU-6266 ở cuối). Chưa khớp mà chỉ gắn đơn mua thì chênh lệch còn nằm ở 335.
- Bên bán: phiếu dịch vụ `wantsInvoice` hoàn thành từ mốc mà chưa có hóa đơn bán ghi Nợ 131 / Có 3387. Gắn hóa đơn sau thì bút toán này giữ nguyên; hóa đơn bán ghi bình thường và thêm cặp Nợ 3387 / Có 131 đúng số đã treo. Mỗi phiếu tất toán một lần, ở hóa đơn hiệu lực gắn sớm nhất. Người mua khác khách của phiếu thì cặp tất toán mang đối tượng của phiếu.
- Giá vốn của phiếu `wantsInvoice` (phiếu xuất từ mốc) vào sổ có hóa đơn ngay, không đợi hóa đơn.
- Đồng bộ kho xong thì `refreshAccrualInvoices` làm mới hóa đơn liên quan. Gỡ hóa đơn khỏi phiếu báo thêm sự kiện `INVOICE` cho hóa đơn vừa gỡ.
- Còn để lại: hoàn tác lô đối chiếu chỉ báo khi cờ công nợ đổi, nên hóa đơn vừa gỡ ở đường này có thể chưa làm mới ngay.
- Smoke `garage-invoice-accrual` (14 kiểm tra).

## Điều chuyển kho khác chi nhánh (2026-12-25, KINDU-6243)

- Nguồn `STOCK_TRANSFER`, adapter `adapters/stock/stock-transfer-posting.adapter.ts`. Chỉ phiếu khác chi nhánh đã nhận (`POSTED`) mới có bút toán; ngày bút toán là ngày nhận.
- Nợ hàng tồn chi nhánh nhận / Có hàng tồn chi nhánh gửi theo giá vốn bên gửi; mỗi chi nhánh tự cân qua 1388. Hàng có và không hóa đơn vẫn tách theo sổ.
- Đây là nguồn duy nhất có dòng thuộc nhiều chi nhánh: `PostingSource.linesCarryBranch` và `PostingPrebuiltLine.branchId`. Nguồn khác vẫn lấy chi nhánh ở đầu chứng từ.
- Điều chuyển trong chi nhánh không sinh bút toán; dòng `TRANSFER` trong sổ kho bị bỏ qua khi dựng dòng giá vốn.

## Tất toán 335 theo cặp khớp và chốt không có hóa đơn (2026-12-25, KINDU-6266)

- `purchaseAccrualParts` lấy phần đã khớp (`MATCHED_RECEIPTS_SQL`) trước: Nợ 335 đúng giá trị phiếu nhập, chênh lệch với tiền hóa đơn vào TK giá vốn của mã hàng, kèm cảnh báo `ACCRUAL_PRICE_DIFF`. Phần chưa khớp mới theo liên kết đơn mua (`ACCRUED_RECEIPTS_SQL`, đã trừ phần khớp và phần chốt), không tính hai lần.
- Loại nguồn `RECEIPT_NO_INVOICE` (scope `STOCK`, `adapters/stock/receipt-no-invoice-posting.adapter.ts`), `source_id` là id dòng chốt, số tham chiếu là số phiếu nhập. Sổ có hóa đơn: Nợ 335 / Có hàng tồn (phần còn kho), Có 1388 (phần đã xuất). Sổ không hóa đơn: Nợ hàng tồn, Nợ 1388 / Có 331.
- `PostingLineBag.add` báo thiếu tài khoản cả khi số tiền bằng 0, nên adapter chỉ thêm dòng khi số tiền lớn hơn 0.

## Duyệt, từ chối, hủy theo cặp (2026-12-25, KINDU-6337)

Áp cho mọi chứng từ có bút toán ở hai sổ. Cổng ghi có thêm `findPair` (đã khóa dòng).

| Lệnh | Bút toán cặp đang chờ duyệt | Cặp đã ghi sổ |
|---|---|---|
| Duyệt | Cả hai ghi sổ trong một savepoint; một cái không đạt thì không cái nào ghi sổ, trả lý do cho cả hai | Vẫn duyệt được cái còn chờ |
| Từ chối, xóa | Cả hai, chung lý do | Lỗi `PAIR_POSTED` |
| Hủy | Chỉ hủy cái đã ghi sổ, cái chờ giữ nguyên | Hủy cả hai |

- Điều kiện xét trên chính bút toán nằm ở `engines/posting-approval.ts` (`entryRefusal`). `abstract-posting-flow.service.ts` đã đúng 500 dòng, thêm việc mới phải tách.
- Test: `abstract-posting-flow.pair.spec.ts`. Smoke `bun run test:smoke:garage-entry-pair` (11 kiểm tra, có ghi DB dev/demo).

## Bút toán lương `PAYROLL_RUN` (KINDU-7177, 2027-01-02)
- Scope `STOCK`, `adapters/stock/payroll-run-posting.adapter.ts`, `source_id` là id kỳ lương đã chốt, số tham chiếu `BL-yyyyMM-<mã chi nhánh>`, ngày là ngày cuối tháng. Mọi dòng ở sổ có hóa đơn.
- Nợ 6421 theo chi nhánh chịu chi phí, Có 334 ở chi nhánh trả; Nợ 334 / Có 3383 (phần nhân viên), 3335, 141 (tạm ứng), 711 (phạt). Phần công ty đóng ghi Có 3383. Khác chi nhánh thì engine cân qua 1388.
- "Trừ khác" và tài khoản chưa có trong danh mục (ví dụ 3335) vào tài khoản tạm, kế toán phải chọn trước khi duyệt.
- Adapter chỉ đọc số gộp bằng SQL. Không đưa tên, mã hay số tiền từng người vào bút toán, ghi chú, log.
