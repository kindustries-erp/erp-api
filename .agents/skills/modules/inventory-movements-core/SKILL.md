---
name: inventory-movements-core
description: Lõi v2 nhập / xuất / điều chỉnh kho dùng chung (sổ số dư, sổ giao dịch, lớp giá FIFO, engine cộng/trừ tồn có khóa, nền chứng từ có dòng), và các module garage dùng lõi này. Đọc trước khi sửa tồn kho garage hoặc thêm module kho mới.
---

# Module tri thức: inventory-movements-core

## 1. Ranh giới

- **Lõi** `src/v2/core/flows/inventory-movements/`: không có controller, không biết nghiệp vụ hay tên bảng cụ thể.
  - `entities/ledger/`: `BaseStockBalanceEntity`, `BaseStockTransactionEntity`, `BaseStockCostLayerEntity` (cột nền, không gắn bảng). Bảng cụ thể do module khai báo và truyền qua `StockLedgerConfig.tables`. Đặt trong thư mục con để generator `api-workflow-module` không đọc nhầm thành trường nền của header.
  - `entities/base-stock-voucher.entity.ts`: nền header chứng từ (id, status, createdBy, timestamps, isDeleted).
  - `entities/lines/base-stock-voucher-line.entity.ts`: nền dòng chứng từ (itemCode, qty, unitCost, amount, direction). Đặt trong `lines/` vì cùng lý do trên.
  - `dto/base-stock-voucher-line.dto.ts`, `dto/stock-voucher-response.dto.ts`: DTO dòng khi tạo và DTO response chứng từ.
  - `helpers/stock-voucher.mapper.ts`: `toStockMoveLine` (dòng chứng từ → `StockMoveLine`), `fromCreateLineDto`, `toLineResponse`, `toVoucherResponse`.
  - `services/stock-balance.service.ts`: khóa số dư, tạo dòng bằng `ON CONFLICT` theo unique index partial.
  - `services/stock-movement-engine.service.ts`: `post` (cộng/trừ, chặn tồn âm) và `reverse` (đảo đúng giá đã ghi, ghi bút toán `_CANCEL`).
  - `costing/`: `weighted-avg.strategy.ts`, `fifo.strategy.ts`, `costing.factory.ts`.
  - `services/abstract-stock-voucher-command.service.ts`: vòng đời DRAFT → POSTED → CANCELLED. Kiểm trạng thái **trước** khi chạy hook `beforeTransition`.
  - `services/abstract-stock-line-voucher-command.service.ts`: nền chứng từ có dòng (tạo/sửa nháp, xóa mềm, post/cancel gọi engine). Module con khai báo `ledger`, `lineEntity`, `transactionType`, `resolveDirection`.
  - `services/abstract-stock-line-voucher-query.service.ts`: nền đọc (danh sách, chi tiết, số chứng từ theo ngày). Phụ thuộc `goods-receipts-core` (`BaseVoucherEngineService`) để đánh số.
  - `helpers/stock-voucher-union-sql.helper.ts` (+spec): dựng SQL thuần cho danh sách gộp (`buildUnionSourceSql`, `buildVoucherWhere`, `buildVoucherOrder`, `parseColumnFilters`, `escapeLike`) và whitelist cột (`STOCK_VOUCHER_UNION_*`).
  - `services/stock-voucher-union-query.service.ts`: class thường (không `@Injectable`), đọc danh sách chứng từ gộp nhiều bảng bằng `UNION ALL`. Nhận `StockVoucherUnionSource[]` do module khai báo (loại, bảng, ánh xạ cột); tên bảng, cột, sort đi qua whitelist/regex, giá trị lọc luôn là tham số. Có `findAll` (kèm summaries `totalAmount` và `extraData.typeCounts`: số phiếu theo loại, bỏ qua bộ lọc loại, đủ mọi loại mặc định 0) và `findColumnOptions`. DTO: `query-stock-voucher-union.dto.ts`, `stock-voucher-union-response.dto.ts`.
  - `services/stock-ledger-query.service.ts`: class thường, đọc số dư (`listBalances`: tab ALL/IN_STOCK/OUT_OF_STOCK/NEGATIVE, lọc `column_filters` và `column_operators`, tổng, số mã theo tab), tùy chọn cột (`findBalanceColumnOptions`, hỗ trợ gợi ý giá trị và sắp xếp số học cho cả các cột số dư vật lý và các cột biến động kho `qtyReceived`, `qtyIssued`, `qtyAdjusted`, trả trang rỗng cho cột ngoài whitelist), và thẻ kho (`listTransactions`) của một ledger. Hỗ trợ sort và lọc đa chiều trên cả 3 cột biến động thông qua subquery kết nối bảng giao dịch kho. Phạm vi `ledgerScope` và bảng lấy từ `StockLedgerConfig`, không nhận từ query. DTO: `query-stock-ledger.dto.ts`, `stock-ledger-response.dto.ts`.
  - `listBalances` trả `{ items, pagination, summaries, extraData: { tabCounts } }`; `summaries` gồm qtyOnHand, inventoryValue, qtyReceived, qtyIssued, qtyAdjusted, mỗi key `{ total, pageSubtotal, cumulative }` (cùng shape với chứng từ).
  - `helpers/stock-ledger-transaction-calc.helper.ts`: tính toán lũy kế và phân bổ FIFO trên thẻ kho; chuyển tiếp `createdAt` timestamp vào `StockTransactionItemDto` để Frontend làm tie-breaker khi các giao dịch diễn ra trong cùng một ngày.
  - `helpers/stock-ledger-movement-sums.helper.ts`: nhập/xuất/điều chỉnh cộng dồn toàn thời gian cho `listBalances`. Nhập = SUM(qty_in) và Xuất = SUM(qty_out) với giao dịch thường (không ADJUSTMENT/ADJUSTMENT_CANCEL); Điều chỉnh = SUM(qty_in − qty_out) với ADJUSTMENT/ADJUSTMENT_CANCEL (có dấu). Theo từng mã của trang (`loadMovementSumsByItem`) và tổng theo tập mã khớp tab/tìm kiếm (`loadMovementTotals`). Hỗ trợ lọc, sort và column options qua `BALANCE_TABLE_COLUMNS` trong `StockLedgerQueryService`.
- **Sổ tồn garage** `src/v2/modules/inventory-movements-garage-ledger/`: cấu hình `INVENTORY_MOVEMENTS_GARAGE_LEDGER` (scope `GARAGE`, `WEIGHTED_AVG`) và 3 entity `garage_stock_balances`, `garage_stock_transactions`, `garage_stock_cost_layers`. Module `InventoryMovementsGarageLedgerModule` đăng ký 3 entity cho TypeORM (autoLoadEntities) và mở API đọc `GET /api/v2/inventory-movements-garage-ledger/balances|transactions|column-options` (RBAC `garage_stock_ledger:read`, facade `InventoryMovementsGarageLedgerService`); ba module garage import nó.
- **Module garage** (mỗi module chỉ chứa entity header, entity dòng, DTO, loại giao dịch, chiều, tiền tố số chứng từ):
  - `src/v2/modules/inventory-movements-garage-receipts/`
  - `src/v2/modules/inventory-movements-garage-issues/`
  - `src/v2/modules/inventory-movements-garage-adjustments/`
  - `src/v2/modules/inventory-movements-garage-vouchers/`: danh sách chứng từ gộp 4 loại (PURCHASE_RECEIPT từ `goods_receipts_garage`, OTHER_RECEIPT, ISSUE, ADJUSTMENT), chỉ đọc, `GET /api/v2/inventory-movements-garage-vouchers` và `/column-options`, RBAC `garage_stock_vouchers:read`. Cấu hình nguồn ở `config/inventory-movements-garage-vouchers.config.ts`.

## 2. Quy tắc

- Tồn không bao giờ âm: xuất thiếu thì ném `BadRequestException`, không cắt về 0.
- Mọi cộng/trừ tồn chạy trong transaction của chứng từ, sau khi đã khóa header.
- Phương pháp giá vốn khai báo ở cấu hình ledger (`INVENTORY_MOVEMENTS_GARAGE_LEDGER`: `WEIGHTED_AVG`), không đổi theo request. Đổi phương pháp khi đã có số dư là sai số tồn cũ.
- Đảo phiếu (`cancel`) không xóa bút toán gốc; chỉ ghi thêm `*_CANCEL`.
- Bảng mới không có tiền tố `erp_`. Bảng nhập garage (module `goods-receipts-garage`) đã đổi tên sang `goods_receipts_garage`, `goods_receipt_lines_garage`, `inventory_balances_garage` (migration `20261108100000`), đã hợp nhất từ 2026-11-11: phiếu nhập garage ghi thẳng sổ `garage_stock_*` (`documentType GOODS_RECEIPT_GARAGE`) qua `procurement-process-garage`; `inventory_balances_garage` không còn được ghi.
- Tên bảng, `docType` (`GARAGE_STOCK_*`) và giá trị resource RBAC (`garage_stock_*`) đã lưu dữ liệu, không đổi theo tên module.

## 3. Thứ tự đọc khi sửa

1. `services/stock-movement-engine.service.ts` (cộng/trừ, đảo).
2. `services/abstract-stock-line-voucher-command.service.ts` (dòng chứng từ → `StockMoveLine`, gọi engine).
3. Module cụ thể (chỉ chứa entity, loại giao dịch, chiều, tiền tố số chứng từ).

## 4. Trạng thái

- Mã đã có, spec đã pass: lõi (costing, engine, nền chứng từ có dòng) và 3 module garage.
- Đã áp dụng lên `erp_greenway_staging`: `20261106130000` (tạo `stock_*`, sau đó đã được thay thế), `20261106130100` (bảng phiếu garage), `20261106140000` (xóa `stock_*` rỗng, tạo `garage_stock_*`).
- Dữ liệu tồn garage cũ đã chuyển sang `garage_stock_balances` trên staging (1 dòng, qty 0), bằng `scripts/migrate-inventory-movements-garage-balances.ts`.
- UI (erp-web) chưa làm.

## extraData (JSON tùy biến, 2026-11-08)

- **DB**: cột `extra_data jsonb NOT NULL DEFAULT '{}'` (CHECK: object) trên: `garage_stock_receipts`, `garage_stock_receipt_lines`, `garage_stock_issues`, `garage_stock_issue_lines`, `garage_stock_adjustments`, `garage_stock_adjustment_lines`. Migration `20261108120000-add-extra-data-to-v2-tables.ts`. Dữ liệu cũ là `{}`.
- **DTO**: field `extraData?: Record<string, unknown>` (`@ExtraDataField()`, base-core). Không gửi thì không đổi.
- **Ghi**: tạo mặc định `{}`. Sửa header merge cấp 1 (`null` xóa key). Dòng chứng từ ghi theo payload, không merge.
- **Giới hạn**: 16 KB, sâu 5 cấp, key ≤ 64 ký tự, cấm `__proto__`/`constructor`/`prototype` (400 qua `RejectUnsafeExtraDataPipe` và service).
- **Response**: luôn có `extraData` (object).

## Thẻ kho & Số dư lũy kế (2026-11-16)

- `GET /api/v2/inventory-movements-garage-ledger/transactions`:
  - `QueryStockLedgerTransactionsDto`: nới lỏng `pageSize` tới 1000 thông qua `PagedQuery` chuẩn để cho phép client tải lịch sử giao dịch lớn khi render thẻ kho.
  - `StockLedgerTransactionCalcHelper` (`calculateStockLedgerTransactions`): helper chuyên trách tính toán số dư tồn lũy kế (`balanceQty`, `balanceAmount`, `unitCost`) theo trình tự thời gian giao dịch, hỗ trợ cả FIFO và Bình quân gia quyền.
  - Phía Web (`StockLedgerDrawer`): phân rã lô giá theo FIFO và Bình quân di động bằng pure client engine `calculateStockLedger`, không phụ thuộc tham số `costingMethod` trên query API để đảm bảo tương thích ngược với mọi môi trường backend.


- `GET /api/v2/inventory-movements-garage-{adjustments,receipts,issues}` trả `{ items, pagination }` (`StockVoucherListResponseDto`, `PaginationMetaDto`). Không còn key phẳng `total/page/pageSize/totalPages`.
- `items` là đầu phiếu (`StockVoucherListItemResponseDto`, không có `lines`, không lộ entity), dựng bằng `toVoucherSummaryResponse`. `GET :id` vẫn trả `{ data }` kèm `lines`.
- Query dùng `QueryStockVoucherDto`: `page` ≥ 1, `pageSize` 1..200, `search` (số chứng từ), `status`. Giá trị sai trả 400.
- Lõi: `AbstractStockLineVoucherQueryService.findAll` trả `PagedList<H>` qua `toPagedList`.
- Chưa có `column-options`, `summaries`, `extraData` cho list (thêm khi có màn hình web).

## Số liệu chip tab tồn kho (2026-12-19)
- `GET /api/v2/inventory-movements-garage-ledger/stats` (RBAC `garage_stock_ledger:read`, không nhận bộ lọc) trả `{ total, groups: { stockState: { ALL, IN_STOCK, OUT_OF_STOCK, NEGATIVE } }, metrics: { qtyOnHand, inventoryValue } }`. Lõi: `StockLedgerQueryService.getBalanceStats()` + `helpers/stock-balance-stats.helper.ts`, một truy vấn trên cùng nguồn dòng với `balances`.

## Bảng tồn lấy dòng từ danh mục mã hàng (`itemCatalog`, 2026-12-05)
- `StockLedgerConfig.itemCatalog?: { entity, groupField? }` (entity extends `BaseItemEntity`). Khai báo thì `StockLedgerQueryService` chuyển list, column-options, tab sang `StockCatalogBalanceQuery` (`services/stock-catalog-balance-query.ts`): dòng = mã trong danh mục chưa xóa mềm và `isActive`, số dư nối theo mã (mã chưa có phiếu tồn 0); thêm cột `itemType`, `itemGroup` (từ `groupField`). Không khai báo thì giữ bảng số dư như cũ.
- Đang dùng: `inventory-movements-garage-ledger` (`itemCatalog: { entity: GarageItem, groupField: 'itemGroup' }`). Web: cột Loại hàng, Nhóm sản phẩm, chi nhánh trên `StockBalanceTable`.

## Phiếu xuất sinh từ phiếu dịch vụ (2026-12-20, module Plane `garage-stock-flow`, KINDU-5459)

- `garage_stock_issues` có `source_type`, `source_id` (migration `20261220120000`); unique partial một phiếu sống mỗi nguồn (chưa xóa, khác `CANCELLED`). Phiếu từ phiếu dịch vụ: `source_type = 'GARAGE_CASE'`, `source_id = cases_garage.id`.
- Bật bằng env `GARAGE_CASE_STOCK_ISSUE_FROM` (ngày ISO). Chưa đặt thì tắt; phiếu dịch vụ tạo trước ngày này không trừ kho. Bỏ biến là tắt ngay.
- `GarageCaseStockIssueService.syncCase(manager, caseId, actorId)` chạy trong transaction của lệnh phiếu dịch vụ, idempotent. Quyết định do hàm thuần `helpers/case-stock-issue.planner.ts` (`NONE`/`CREATE`/`REPLACE`/`RETRY`/`CANCEL`): trừ kho khi phiếu `IN_PROGRESS` hoặc `COMPLETED`; dòng gộp theo mã; bỏ dòng `DV`, `CK`, không mã, số lượng ≤ 0. Dòng đổi khi phiếu xuất đã ghi sổ thì hủy (đảo sổ) rồi tạo phiếu mới; hủy phiếu cũ TRƯỚC khi kiểm tồn cho bộ dòng mới, vì hàng phiếu cũ đang giữ là của chính phiếu dịch vụ này. Dòng không đổi mà phiếu xuất còn `DRAFT` thì `RETRY`: kiểm tồn lại và thử ghi sổ ở mỗi lần phiếu dịch vụ đổi. Phiếu dịch vụ `COMPLETED` có phiếu xuất `POSTED` thì giữ nguyên hoàn toàn (kể cả khi dòng đổi hoặc bị xóa hết). Phiếu dịch vụ bị hủy hoặc xóa thì phiếu xuất bị hủy, kho hoàn.
- Thiếu tồn hoặc mã chưa có trong danh mục: phiếu dịch vụ vẫn đổi trạng thái, phiếu xuất ở `DRAFT` với `extraData.pending = { reason, itemCodes }` (`INSUFFICIENT_STOCK`, `ITEM_NOT_IN_CATALOG`). Không tự tạo mã hàng. Thủ kho nhập hàng rồi `POST :id/post`, hoặc phiếu tự ghi sổ ở lần khớp kế tiếp (`RETRY`).
- Số phiếu do `createDraft` cấp bằng `nextDocumentNo` (khóa theo `voucherPrefix` và ngày) ngay trước khi lưu, khi client không gửi `voucherNo`; số tự gõ bị trùng trả 409. Phiếu xuất tự sinh vẫn chạy trong savepoint và lấy số lại tối đa 3 lần khi trùng `voucher_no`, vì người khác có thể gõ tay đúng số đó; lỗi unique khác ném ra.
- Phiếu xuất ghi kho theo chi nhánh của phiếu dịch vụ (trống thì chi nhánh garage mặc định), cùng quy ước phiếu nhập. Người thao tác: người gọi lệnh, không có thì người tạo phiếu xuất, rồi người tạo phiếu dịch vụ; không có ai thì chỉ tạo nháp.
- API phiếu xuất: list và `GET :id` trả thêm `sourceType`, `sourceId`, `sourceCode` (số phiếu dịch vụ), `pendingReason`, `pendingItemCodes`; lọc `?sourceId=`. Client không ghi được nguồn. Phiếu có nguồn không sửa, hủy hay xóa tay: `PATCH`, `POST :id/cancel`, `DELETE` trả 400 (`assertManual` ở facade), vì lần khớp sau của phiếu dịch vụ sẽ sinh lại và trừ kho lần nữa; muốn hoàn kho thì sửa phụ tùng hoặc hủy ở phiếu dịch vụ. `POST :id/post` vẫn dùng được.
- Sau commit, facade phiếu xuất (post, cancel) và `publishChanged` phát `DOCUMENT_CHANGED` scope `STOCK` để luồng hạch toán dựng bút toán giá vốn (xem skill `posting-flow-finance`).
- Lõi nhận thêm: `nextVoucherNo(date)` (chỉ để xem số dự kiến), tham số `outer?` (transaction ngoài) ở command service, hook `extraWhere(query)` ở query service.
- Smoke: `GARAGE_STOCK_SMOKE_WRITE=1 bun run test:smoke:garage-stock-flow` (27 kiểm tra).

## Kho hóa đơn garage (2026-12-20, `garage-stock-flow` Chặng B, KINDU-5460)

Sổ thứ hai của garage (scope `GARAGE_INVOICE`, bảng `garage_invoice_stock_*`) dùng lại engine và `StockLedgerQueryService` của lõi, không sửa lõi. Tăng theo hóa đơn mua, giảm theo hóa đơn bán, không sinh bút toán. Chi tiết: skill `inventory-movements-garage-invoice-ledger`.

## Ngăn tồn có và không hóa đơn (2026-12-20, module Plane `garage-stock-accounting`, KINDU-5558..5561)

- Hai sổ kho garage có `invoice_flag smallint not null default 0` trên bảng tồn, giao dịch, lớp giá (migration `20261220190000`). Số dư khóa theo `(sổ, chi nhánh, mã hàng, invoice_flag)`; mỗi ngăn có giá bình quân riêng.
- Nhập theo cờ của dòng. Xuất lấy ngăn 0 trước, hết mới lấy ngăn 1; kiểm thiếu tồn trên tổng hai ngăn. Đảo chứng từ trả đúng ngăn đã lấy.
- Danh mục tồn gộp các ngăn theo mã hàng. Kho hóa đơn luôn ghi ngăn 1 và `branchId` null (chỉ theo dõi số lượng toàn garage).
- `ON CONFLICT` bám unique index mới: code cũ chạy trên DB đã migrate sẽ lỗi khi ghi sổ, nên deploy code cùng lúc với migration.

## Thứ tự ngăn khi xuất và điều kiện danh mục (2026-12-24, KINDU-6215)

- `StockMoveLine.bucketOrder?`: thứ tự ngăn hóa đơn khi xuất. Ưu tiên `invoiceFlag` của dòng, rồi `bucketOrder`, cuối cùng `invoiceBuckets` của sổ.
- `AbstractStockLineVoucherCommandService.issueBucketOrder(manager, header)`: hook cho lớp con, mặc định `undefined`. Phiếu xuất Garage sinh từ phiếu dịch vụ (`source_type='GARAGE_CASE'`) đọc `cases_garage.quote_detail.wantsInvoice`: có thì `[1, 0]` (lấy ngăn có hóa đơn trước). Phiếu đã ghi sổ không tự lấy lại ngăn khi đổi cờ.
- `StockLedgerItemCatalog.where?`: điều kiện thêm trên danh mục (alias `i`) của bảng tồn theo danh mục. Sổ `GARAGE` dùng để loại món `isInvoiceOnly`. Không nhận giá trị từ client.

## Nhiều kho và điều chuyển Garage (2026-12-25, KINDU-6243)

- **Hai lớp số dư.** `garage_stock_balances` giữ số lượng, giá vốn bình quân theo chi nhánh và ngăn hóa đơn. `garage_stock_warehouse_balances` chỉ giữ số lượng theo kho, cùng chi nhánh và ngăn. Tổng các kho của một chi nhánh luôn bằng số dư chi nhánh; engine ghi cả hai trong một transaction.
- **Danh mục kho** là module `warehouses-garage` (`api/v2/warehouses-garage`). Mục đích: `MAIN` (nhận hàng), `WORKSHOP` (thợ lấy trước), `DEFECT` (không cấp cho phiếu dịch vụ), `TRANSIT` (hệ thống tạo, hàng đi giữa hai chi nhánh). Kho còn hàng không ngừng dùng, không xóa được; không đổi được chi nhánh.
- **Họ khác không khai báo kho** (`StockLedgerWarehouses` để trống) thì engine chạy như cũ.
- **Chọn kho khi không chỉ định:** nhập vào kho mặc định của chi nhánh, xuất lấy `WORKSHOP` rồi `MAIN`. Phiếu dịch vụ thiếu ở các kho được lấy mà kho khác cùng chi nhánh còn đủ thì chờ với lý do `STOCK_IN_OTHER_WAREHOUSE`. Đổi kho phiếu của phiếu dịch vụ: `PATCH inventory-movements-garage-issues/:id/warehouse` `{warehouseId | null}`.
- **Phiếu điều chuyển** là module `inventory-movements-garage-transfers`, số phiếu `GST`. Cùng chi nhánh: `DRAFT → POSTED`, giao dịch `TRANSFER`, không bút toán. Khác chi nhánh: `DRAFT → SENT` (`POST :id/send`, hàng sang kho `TRANSIT` bên gửi) rồi `SENT → POSTED` (`POST :id/post`, bên nhận xác nhận, giao dịch `TRANSFER_BRANCH`, sinh bút toán). Hủy trả hàng về kho gửi.
- **Đảo phiếu theo kho:** đảo xuất trả hàng về kho gốc; kho đó đã ngừng dùng hoặc xóa thì về kho chính mặc định (`warehouses.returning`), dòng `_CANCEL` ghi theo kho thật sự nhận. Đừng chặn giá trị âm trong `weighted-avg.strategy.ts`: kho hóa đơn đảo rồi ghi lại khi sửa hóa đơn, giá trị âm tạm thời là hợp lệ; chốt đặt ở từng loại phiếu.
- **Hủy phiếu điều chuyển đã nhận:** chặn 409 khi bên nhận còn chứng từ hiệu lực đã lấy hàng cùng mã, cùng ngăn (`transfer-reverse-guard.helper.ts`); muốn trả hàng thì lập phiếu chuyển ngược. Dòng đảo ghi ngày nhận.
- **Khóa:** đọc kho dùng `FOR KEY SHARE`, nên xóa hoặc ngừng dùng kho phải chờ phiếu đang ghi sổ; tồn theo kho chỉ khóa ở ngăn mà số dư chi nhánh đã khóa. Đừng khóa cả hai ngăn, sẽ khóa chéo với phiếu nhập và phần bù hóa đơn.
- **Đổi kho phiếu xuất của phiếu dịch vụ:** phiếu đã ghi sổ mà kho mới không đủ hàng thì 400 và giữ phiếu cũ.
- **Trước khi chạy migration nhiều kho ở DB khác:** migration tự dừng nếu còn tồn không ghi chi nhánh. Từ lúc migrate tới lúc bản API mới chạy không được ghi sổ kho garage, vì bản cũ không cộng trừ tồn theo kho; xong thì đối chiếu tổng tồn các kho với `garage_stock_balances` theo chi nhánh, mã, ngăn.
- **Đọc sổ:** không lọc kho thì tổng nhập, xuất bỏ mọi giao dịch `TRANSFER%`, thẻ kho ẩn `TRANSFER` và `TRANSFER_CANCEL`. Lọc `warehouseId` (`balances`, `stats`, `transactions`) thì các dòng này hiện và được tính. Trị giá theo kho = số lượng ở kho × giá bình quân chi nhánh. `GET item-warehouses?itemCode=` trả phân bổ một mã theo kho.
- Migration `20261225160000`, `20261225170000`: dữ liệu cũ gán vào kho `MAIN` của từng chi nhánh.

## Chuyển ngăn hóa đơn trong cùng kho (2026-12-25, KINDU-6266)

`moveInvoiceBucket` (`inventory-movements-garage-invoice-ledger/helpers/invoice-bucket-move.helper.ts`) là chỗ duy nhất chuyển hàng giữa ngăn 0 và ngăn 1, dùng cho hóa đơn thay thế bù (0 sang 1) và chốt không có hóa đơn (1 sang 0). Hai dòng sổ kho mang `transaction_type = ADJUSTMENT`, phân biệt bằng `document_type` (`GARAGE_INVOICE_OFFSET`, `GARAGE_RECEIPT_NO_INVOICE`). Hàng đang ở chi nhánh khác hoặc trên đường thì từ chối.
