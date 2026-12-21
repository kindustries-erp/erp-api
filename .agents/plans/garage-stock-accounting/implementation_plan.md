# Hoàn thiện kho và hạch toán garage V2 theo chi nhánh và hóa đơn (erp-api + erp-web)

Track: T2, không đụng V1. Thứ tự: DB → API → UI → QC.
Slug bản chốt: `erp/erp-api/.agents/plans/garage-stock-accounting/implementation_plan.md`
Plane (project KINDU): nối tiếp Đợt 1 `account-dimensions` và Đợt 2 `garage-stock-flow` (đều Done). Duyệt plan này là đồng ý tạo Module `garage-stock-accounting`, Cycle, Story và Task trước khi sửa code.

## Context

Review Đợt 1 và 2 cho thấy các phần đã có nhưng chưa nối thành luồng kế toán đúng: kho không biết hàng có hay không có hóa đơn, phiếu nhập không sinh bút toán, chứng từ garage không có chi nhánh, mã hàng chưa có tài khoản. Đây là DB demo nên không vá dữ liệu cũ: sửa logic, xóa dữ liệu V2 liên quan, rồi chạy lại E2E.

Số liệu `erp_demo` ngày 2026-12-20 (chỉ đọc):

| Chứng từ | Chi nhánh hiện tại | Cờ có/không hóa đơn |
| :--- | :--- | :--- |
| Phiếu nhập garage | **0/51 phiếu có chi nhánh** | Chưa có trường này |
| Đơn mua garage | 0/115 | Chỉ có số hóa đơn NCC, tùy chọn |
| Đề nghị mua garage | 2/122 (PQ) | Không cần |
| Nhập khác, phiếu xuất | 0/17, 0/30 | Chưa có trường này |
| Phiếu dịch vụ | 771 phiếu KGara đều PQ; 5 phiếu tạo trên ERP: 4 trống, 1 LVL | Suy từ hóa đơn bán đã gắn |
| Hóa đơn mua | 117 trống; còn lại ĐT, PQ, LVL | Luôn là có |
| Hóa đơn bán | Đủ chi nhánh | Luôn là có |
| Thu chi | 7 trống, còn lại ĐT và LVL | Có trường, nhưng tất cả đang trống |

## Trả lời câu 1: khi nào vào tài khoản có mã chi nhánh và 1/0

Tài khoản con là `<gốc><XX><Y>`. Ví dụ `156` + `01` (PQ) + `0` (không hóa đơn) = `156010`. Hệ thống chọn tài khoản con **lúc tạo bút toán chờ duyệt**, không phải lúc lập chứng từ. Cần đủ bốn điều kiện:

1. Tài khoản gốc đã bật tách.
2. Chi nhánh đã có mã số và đã sinh tài khoản con.
3. Biết chi nhánh của chứng từ.
4. Biết có hay không có hóa đơn.

**Biết chi nhánh từ đâu:** lấy từ chứng từ nguồn, theo bảng dưới. Chứng từ nhiều chi nhánh thì số tiền chia đều như hiện nay.

**Không biết chi nhánh thì sao:**

- **Chứng từ garage:** tự lấy PQ, nên không còn trường hợp trống.
- **Hóa đơn, thu chi ngoài garage:** hệ thống không đoán. Bút toán vẫn tạo, dòng nằm ở tài khoản gốc (`156`), kèm cảnh báo và **không duyệt được** cho đến khi kế toán bổ sung. Thiếu cờ hóa đơn cũng xử lý như vậy. Cơ chế này đã có.

## Trả lời câu 2: garage mặc định PQ và cách ghi nhận hóa đơn

Phiếu nhập **chưa phân loại theo chi nhánh**. Có cột và ô chọn nhưng đang trống hết, vì phiếu nhập lấy chi nhánh từ đơn mua, mà đơn mua cũng trống. Sau khi làm:

| Chứng từ | Chi nhánh (XX) | Có/không hóa đơn (Y) | Lúc sinh bút toán |
| :--- | :--- | :--- | :--- |
| Đề nghị mua, đơn mua | Mặc định PQ, sửa được | Không áp dụng | Không hạch toán |
| Phiếu nhập | Theo đơn mua; không có đơn thì PQ | Người lập chọn trên **từng dòng**, mặc định "Có" | Dòng "Không": khi ghi sổ phiếu. Dòng "Có": chờ hóa đơn mua |
| Hóa đơn mua | Chi nhánh của hóa đơn; trống mà có dòng đã ghép mã hàng garage thì PQ | Luôn 1 | Khi hóa đơn về |
| Phiếu dịch vụ | Mặc định PQ, không lấy theo chi nhánh đang chọn trên thanh trên cùng | 1 nếu đã gắn hóa đơn bán còn hiệu lực, ngược lại 0 | Khi hoàn thành mà không có hóa đơn bán |
| Phiếu xuất kho | Theo phiếu dịch vụ; xuất tay thì PQ | Giá vốn theo hóa đơn bán; hàng tồn theo nguồn mua | Khi ghi sổ phiếu xuất |
| Hóa đơn bán | Chi nhánh của hóa đơn | Luôn 1 | Khi hóa đơn về |
| Nhập khác, điều chỉnh | Mặc định PQ | 0 | Khi ghi sổ |
| Thu chi | Chi nhánh trên phiếu | Người lập chọn; trống thì không duyệt được | Như hiện nay |

**"Không có" khác "chưa có":**

- **Mua:** chọn "Có" nghĩa là hóa đơn sẽ về. Phiếu nhập vào kho ngay nhưng chưa sinh bút toán, nhờ vậy không ghi trùng khi hóa đơn tới. Hàng chưa có hóa đơn về xem ở cột chênh lệch tồn thật và tồn hóa đơn sẵn có.
- **Bán:** phiếu hoàn thành chưa có hóa đơn sinh bút toán Y = 0 ở trạng thái chờ duyệt. Hóa đơn gắn vào sau thì bút toán này tự gỡ. Nếu kế toán đã duyệt thì hệ thống báo phải hủy bút toán trước, không tự sửa sổ.

## Bút toán sau khi làm

| Tình huống | Nợ | Có |
| :--- | :--- | :--- |
| Nhập hàng không hóa đơn | 156 (Y0) | 331 (Y0) |
| Hóa đơn mua về | 156 (Y1), 1331 | 331 (Y1) |
| Xuất phụ tùng cho phiếu dịch vụ | 632 (Y theo hóa đơn bán) | 156 (Y theo nguồn mua) |
| Hoàn thành, không hóa đơn bán | 131 (Y0) | 511 (Y0) |
| Hóa đơn bán | 131 (Y1) | Doanh thu theo mã hàng (Y1), 3331 |
| Nhập khác, điều chỉnh | 156 (Y0) hoặc tài khoản tạm | Tài khoản tạm hoặc 156; kế toán chọn lại rồi mới duyệt |

Ví dụ kịch bản 3 (mua không hóa đơn, bán có hóa đơn) tại PQ: Nợ `632011` 160.000 / Có `156010` 160.000.

## User Review: mặc định em đang dùng

1. **Tồn kho tách theo chi nhánh của chứng từ.** Hiện chỉ có kho PQ nên cách dùng không đổi; thêm kho khác sau này không phải sửa lại. Phiếu xuất và phiếu nhập phải cùng quy ước, nếu chỉ gắn PQ cho phiếu nhập thì phiếu xuất sẽ báo thiếu hàng.
2. **PQ là giá trị mặc định, không phải ràng buộc.** Không chặn hay lọc garage theo chi nhánh.
3. **Xuất kho lấy hàng không hóa đơn trước**, hết mới lấy hàng có hóa đơn. Mỗi ngăn có giá bình quân riêng.
4. **Doanh thu không hóa đơn** lấy toàn bộ phải thu, không tách thuế.
5. **Mã số chi nhánh**: PQ = 01, ĐT = 02, LVL = 03. Có tài khoản con rồi thì không đổi được mã.
6. **Kịch bản 3**: số dư 156 (Y1) sẽ khác kho hóa đơn, vì hàng bán có hóa đơn lấy từ ngăn không hóa đơn.
7. **Hóa đơn mua gắn chi nhánh khác PQ** nhưng có hàng garage: giữ chi nhánh trên hóa đơn, hiện cảnh báo lệch để kế toán sửa. Hệ thống đang suy chi nhánh hóa đơn mua theo NCC nên có thể sai.

**Ngoài phạm vi:** tài sản cố định, khấu hao, 242 (đợt riêng); staging và production; đổi cờ trên phiếu nhập đã ghi sổ; gán cờ cho 2.190 phiếu thu chi cũ.

## Thay đổi DB (một migration, đủ `up`/`down`)

- `invoice_flag smallint not null default 0` trên bảng tồn, giao dịch, lớp giá của hai sổ kho garage; unique index tồn thêm `invoice_flag`. Kho hóa đơn luôn ghi 1.
- `has_invoice boolean not null default true` trên `goods_receipt_lines_garage`.
- CHECK `CHK_journal_entries_finance_source_type` thêm `GOODS_RECEIPT`, `STOCK_RECEIPT`, `STOCK_ADJUSTMENT`, `SERVICE_CASE`.
- Không thêm cột chi nhánh: các bảng chứng từ đã có `branch_id`.

## Task

Đường dẫn API tính từ `erp/erp-api/src/v2/`, web từ `erp/erp-web/src/v2/`. Mỗi service hoặc helper sửa đều kèm spec.

### Phase 1: DB

- **1.1.1** Entity sổ kho thêm `invoiceFlag`: `core/flows/inventory-movements/entities/ledger/*`, entity hai sổ garage.
- **1.1.2** `hasInvoice` trên entity dòng phiếu nhập (`modules/goods-receipts-garage/entities/`).
- **1.2.1** Migration và spec; chạy thử `up`, `down`, `up` trên `erp_demo`.

### Phase 2: API

**Chi nhánh mặc định**

- **2.1.1** Helper `resolveGarageBranch(manager, branchId?)`: có thì giữ, trống thì tìm theo mã `GARAGE_DEFAULT_BRANCH_CODE` (mặc định `PQ`); không tìm thấy thì báo lỗi rõ. Tham khảo `loadDefaults` ở `modules/cashflow-garage/migration/v1-migration.steps.ts`. Không ghi cứng UUID.
- **2.1.2** Dùng cho đề nghị mua, đơn mua, phiếu nhập (`receiptFieldsFromOrder` giữ nguyên quy tắc theo đơn). Lưu cả `branchName`.
- **2.1.3** Dùng cho nhập khác, điều chỉnh, phiếu xuất tay và `case-command.service.ts` khi tạo phiếu dịch vụ.

**Kho**

- **2.2.1** Khóa số dư theo `(sổ, chi nhánh, mã hàng, Y)`: `stock-balance.service.ts`, `stock-catalog-balance-query.ts`.
- **2.2.2** `stock-movement-engine.service.ts`: nhập theo Y, xuất Y0 rồi Y1, trả về phần đã lấy ở mỗi ngăn; đảo đúng ngăn cũ.
- **2.2.3** DTO phiếu nhập nhận `hasInvoice`; `garage-procurement-process-stock.adapter.ts` truyền xuống sổ.
- **2.2.4** `garage-case-stock-issue.service.ts`: dùng chi nhánh của phiếu dịch vụ thay cho `null` (dòng 292, 325), kiểm thiếu tồn trên tổng hai ngăn, lưu phần đã lấy để hạch toán.
- **2.2.5** "Quét lại" kho hóa đơn đảo hóa đơn bán trước hóa đơn mua (`garage-invoice-stock.service.ts`).

**Hạch toán**

- **2.3.1** Lõi `posting.engine.ts`: Y theo từng dòng, dòng không có thì lấy theo chứng từ; mở rộng loại nguồn.
- **2.3.2** Adapter phiếu xuất: hàng tồn theo ngăn, giá vốn theo hóa đơn bán còn hiệu lực (bỏ hóa đơn đã xóa hoặc hủy).
- **2.3.3** Adapter phiếu nhập: chỉ các dòng "Không hóa đơn".
- **2.3.4** Adapter phiếu dịch vụ hoàn thành không hóa đơn bán; gắn hóa đơn sau thì gỡ bút toán chờ duyệt.
- **2.3.5** Hóa đơn mua và bán: dòng đã ghép dùng tài khoản của mã hàng (`resolveGarageItemAccounts`, gồm `revenueAccountId` chưa được dùng), dòng khác theo quy tắc cũ. Chi nhánh trống thì PQ, lệch thì cảnh báo.
- **2.3.6** Adapter nhập khác và điều chỉnh, đối ứng tài khoản tạm.
- **2.3.7** Phát sự kiện sau commit cho các nguồn mới qua `syncStockQuietly`.
- **2.3.8** Chặn duyệt khi còn dòng ở tài khoản cha đã có con, và không cho quy tắc chọn tài khoản cha.

### Phase 3: Web

- **3.1.1** Form đề nghị mua, đơn mua, phiếu nhập, phiếu kho garage điền sẵn Phổ Quang và vẫn sửa được. Core nhận giá trị qua props, không chứa tên garage.
- **3.1.2** Form tạo phiếu dịch vụ hiện chi nhánh mặc định PQ, không lấy chi nhánh đang chọn trên thanh trên cùng.
- **3.2.1** Cột "Hóa đơn" (Có/Không) trên dòng phiếu nhập, kèm nút áp cho tất cả dòng; mẫu `CashflowHasInvoiceField`.
- **3.2.2** Nhật ký chung: nhãn và liên kết cho bốn loại nguồn mới, cảnh báo lệch chi nhánh. Đủ VI và EN.

### Phase 4: Dọn DB demo và QC

- **4.1.1** Script `scripts/clear-garage-stock-v2.ts`: mặc định dry-run, cần `--apply`, từ chối DB production, in số dòng từng bảng.
- **4.1.2** Báo `SELECT current_database()`, backup bằng `liouni-db`, dry-run, rồi xóa trên `erp_demo`.
- **4.1.3** Cấu hình demo: mã số ba chi nhánh, nhóm hàng có tài khoản 156/511/632, bật tách 131, 156, 331, 511, 632 (tách ở tài khoản chi tiết nếu có), sinh tài khoản con; gán PQ cho 4 phiếu dịch vụ đang trống.
- **4.2.1** Sửa phần dọn của E2E (gửi `note` thay `reason`, kiểm kết quả trả về): `garage-stock-scenarios.e2e.mjs:551`, `garage-stock-flow.e2e.mjs:300`. Cập nhật smoke API.
- **4.2.2** Chạy lại ba E2E; bổ sung kiểm chi nhánh PQ và mã tài khoản con. Chụp lại ảnh, sửa hướng dẫn.
- **4.3.1** Cập nhật module skill, `/sync-agents`, kiểm note AFFiNE liên quan, `/erp-local-changes-audit` hai repo. Chỉ commit và push khi anh yêu cầu.

## Dữ liệu sẽ xóa trên `erp_demo`

- **Xóa hẳn:** hai sổ kho garage; phiếu xuất, nhập khác, điều chỉnh; phiếu nhập; đơn mua, đề nghị mua; ghép dòng hóa đơn và tên đã học; mã hàng (196), nhóm hàng (5); bút toán V2 (51).
- **Giữ nguyên:** phiếu dịch vụ, hóa đơn, thu chi, sao kê, cấn trừ, công nợ, toàn bộ V1.
- **Cần anh biết:** trong đơn mua có 6 đơn nháp mang tên NCC thật (Ánh Hồng Decal 5, GSM 1), cũng sẽ bị xóa.

Duyệt plan là đồng ý xóa danh sách này, sau khi đã backup. Số dòng thực tế khác nhiều so với trên thì em dừng lại hỏi.

## Verification

1. Từng task chạy spec của file đã sửa (`bunx jest <file>`, `bunx vitest related <file> --run`); cuối phase chạy `bun run type:check`.
2. E2E bằng tài khoản `ai-test-*` trên `erp_demo`, đối chiếu cả giao diện lẫn DB:

| Kịch bản | Kết quả phải có |
| :--- | :--- |
| Mua không HĐ, bán không HĐ | Nợ 156010 / Có 331010; Nợ 632010 / Có 156010; Nợ 131010 / Có 511 (01, 0) |
| Mua có HĐ, bán có HĐ | Phiếu nhập không sinh bút toán; hóa đơn mua ghi 156011; Nợ 632011 / Có 156011 |
| Mua không HĐ, bán có HĐ | Nợ 632011 / Có 156010 |
| Một phiếu nhập có cả dòng Có và Không | Tồn vào hai ngăn; chỉ dòng Không sinh bút toán |
| Không chọn chi nhánh trên form | Chứng từ, sổ kho và bút toán đều là PQ |
| Hóa đơn ngoài garage thiếu chi nhánh | Bút toán ở tài khoản gốc, có cảnh báo, không duyệt được |
| Gắn hóa đơn bán sau khi hoàn thành | Bút toán Y0 chờ duyệt bị gỡ, giá vốn chuyển sang 632011 |

3. Sau E2E: không còn giao dịch kho garage nào có `branch_id` trống; tổng Nợ bằng tổng Có ở mọi bút toán; dữ liệu thử đã tự dọn (kiểm bằng truy vấn).

## Rollback

Khôi phục `erp_demo` từ bản backup ở 4.1.2, hoặc `migration:revert` nếu chỉ lùi schema. Code chưa commit nên không ảnh hưởng bản đang deploy.

## Session Checkpoint

- **Active Task**: None. Phase 1 đến 4 xong ngày 2026-12-20 (Story KINDU-5558 đến 5561, Task cuối KINDU-5590).
- **Phát sinh**: 4.2.3 (KINDU-5603), phiếu nhập không hủy được dù phiếu xuất dùng hàng đó đã hủy; đã sửa trong `garage-receipt-process.helper.ts`.
- **Phát sinh**: 4.3.2 (KINDU-5604), audit trước khi commit: tạo bút toán kho theo lô không còn bỏ sót chứng từ khi nhiều phiếu nhập toàn dòng có hóa đơn; đổi chi nhánh phiếu nhập thì tên đổi theo; form bút toán dùng `DrawerField` và token cảnh báo.
- **Kết quả kiểm**: ba E2E kho garage PASS; smoke stock-flow 35/35, invoice-stock 24/24, account-dimensions PASS; jest API 5.839 PASS; vitest web 2.405 PASS; type-check, eslint, prettier sạch. Form phiếu dịch vụ và đơn mua đã xem trên trình duyệt, điền sẵn PQ.
- **Khác với plan**: tài khoản con thực tế là `1563010` và `5113010` (tách ở tài khoản chi tiết 1563, 5113), không phải `156010`, `511010`.
- **Backup trước khi dọn**: `/home/lio/db-backups/erp_demo/erp_demo-truoc-don-kho-20261220-205205.dump`.
- **Deploy**: `erp_demo` đã chạy migration nhưng bản demo đang deploy còn code cũ, nên ghi sổ kho garage trên bản đó sẽ lỗi tới khi deploy.
- **Không commit**: `.agents/plans/reconciliation-core/wip/` (không thuộc đợt này). `scripts/clear-garage-stock-v2.ts` bị gitignore.
