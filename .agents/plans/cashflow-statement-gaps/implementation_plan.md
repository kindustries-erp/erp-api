# Sao kê V2: nút Tạo giao dịch, lịch sử import dạng bảng, dò khoảng thiếu (erp-api + erp-web)

Track: T2 · Structure: /erp-api-structure + /erp-ui-structure
Branch: `erp-master` cả hai repo. DB trong `.env`: `erp_demo`. **Không có migration.**
Plane: phiên này không có công cụ Plane, chưa tra được tiền lệ. Đề xuất ghi `không theo dõi`, tạo bù sau, liên kết KINDU-4283.
Nối tiếp `erp-api/.agents/plans/cashflow-import-preview-template` (đã xong, **chưa commit**), sửa trên cùng working tree.

## Context

Số dư hệ thống = đầu kỳ + thu − chi. Thiếu một đoạn sao kê thì số dư lệch đúng bằng đoạn đó, upload bù thì tự đúng lại. Nhưng hiện chỉ có cảnh báo lúc bấm "Kiểm tra", chỉ nói lệch bao nhiêu, không nói thiếu từ ngày nào; import xong thì không còn gì nhắc.

Mục tiêu: chọn tài khoản là thấy đang thiếu sao kê khoảng nào, tới khi bù đủ mới hết.

Anh góp ý thêm hai điểm giao diện: "Tạo giao dịch" đang nằm trong menu "Thao tác" nên phải bấm hai lần; lịch sử import là các thẻ rời, tốn chỗ và khó so giữa các lô.

**Trả lời về UX lịch sử: nên đổi sang bảng.** Mỗi lô chỉ có vài trường giống nhau (ngày, người, khoảng giao dịch, số dòng, tệp), nên bảng dễ quét hơn. Một màn hình thấy khoảng 15 lô thay vì 5 như hiện nay. Trên mobile, bảng V2 tự chuyển thành thẻ.

## Spec

- **AC-1** Chọn tài khoản trong drawer import: hiện từng khoảng thiếu, ví dụ "Thiếu giao dịch trong khoảng 30/09/2026 đến 01/11/2026, lệch +30.000.000 đ". Hiện ở cả hai tab, đóng mở lại vẫn còn.
- **AC-2** Bù đủ thì cảnh báo tự hết. Bù một phần thì khoảng thu hẹp. Hoàn tác lô làm hở thì cảnh báo hiện lại.
- **AC-3** Kết quả "Kiểm tra" cho biết các khoảng còn thiếu **nếu** import file này, gồm cả khoảng file sắp tạo ra. Chỉ cảnh báo, không chặn import.
- **AC-4** Không báo nhầm trên dữ liệu đủ: 3 tài khoản NH trên `erp_demo` phải ra 0 khoảng.
- **AC-5** Không dò được (file không có cột số dư, như sổ quỹ hiện nay) thì nói rõ là chưa dò được, không hiện như đã đủ.
- **AC-6** Thiếu đoạn đầu: sao kê đầu tiên không nối với số dư đầu kỳ đã nhập thì báo, kèm gợi ý kiểm tra lại số dư đầu kỳ.
- **AC-7** Nút chính đầu trang là "Tạo giao dịch", bấm một lần là mở. Mũi tên bên cạnh mở menu Import sao kê, Đối chiếu, Xuất Excel. Người không có quyền tạo thì vẫn thấy nút "Thao tác" như cũ.
- **AC-8** Lịch sử import nằm trong một khối của drawer, dạng bảng có phân trang. Cột: Thời điểm, Trạng thái, Người nhập, Khoảng giao dịch, Mới, Cập nhật, Bỏ qua, Tệp gốc. Hoàn tác nằm ở menu từng dòng.
- **AC-9** Hoàn tác lô không còn tệp gốc thì hộp xác nhận nói rõ: hệ thống không lưu tệp này, phải có sẵn file sao kê mới import lại được.

**Ngoài phạm vi**: lọc và sắp xếp trong bảng lịch sử; cảnh báo ở trang danh sách và ở từng lựa chọn của ô tài khoản; gửi thông báo; tự tạo giao dịch bù; đổi công thức số dư; V1.

**Không dò được**: đoạn thiếu có tổng thu bằng tổng chi (số dư vẫn nối khớp); đoạn sau giao dịch mới nhất (đã có "Sao kê tới").

| AC | Task | Kiểm chứng |
| :--- | :--- | :--- |
| 1 | 2.1.2, 4.1.1, 4.1.2 | jest, vitest, E2E |
| 2 | 2.1.1, 3.1.1 | jest, smoke, E2E |
| 3 | 2.1.3, 4.1.3 | jest, vitest, smoke |
| 4 | 2.1.1, 5.1.1 | jest, smoke trên 3 tài khoản |
| 5, 6 | 2.1.1, 4.1.1 | jest, vitest |
| 7 | 4.2.1 | vitest, E2E |
| 8, 9 | 4.2.2 | vitest, E2E |

## Thiết kế

```mermaid
graph LR
  D[(Dòng tiền của tài khoản)] --> G[findStatementGaps: hàm thuần]
  O[Số dư đầu kỳ] --> G
  G --> A[GET import/gaps] --> W[Drawer, dưới ô tài khoản]
  F[File đang kiểm tra] --> L[planImport] --> G2[cùng hàm, gồm dòng sẽ ghi] --> P[Kết quả Kiểm tra]
```

**Thuật toán.** Không so từng dòng theo giờ: nhiều giao dịch trùng giây nên cách này báo giả 25 chỗ trên hai tài khoản đang đủ. Thay vào đó so **theo ngày**: với mỗi ngày, lấy số dư trước và sau từng giao dịch; các số khớp nhau triệt tiêu, còn lại số đầu ngày và cuối ngày. Số cuối ngày trước không khớp số đầu ngày sau là thiếu. Còn dư nhiều cặp trong một ngày là thiếu trong chính ngày đó.

Dòng không có số dư (nhập tay, "Chuyển vốn nội bộ") được cộng vào trước khi kết luận: tài khoản TCB 886111 có 5 dòng như vậy, bỏ qua là báo giả 5 chỗ. Tính bằng số nguyên (×100) để tránh sai số lẻ.

**Đã thử trên dữ liệu thật (chỉ đọc, xóa giả lập trong bộ nhớ, khoảng 2.400 lượt):**

| | Kết quả |
| :--- | :--- |
| Dữ liệu nguyên, 3 tài khoản | 0 báo giả |
| Đoạn bị xóa có thu khác chi | Phát hiện 100%, khoảng ngày luôn bao đúng đoạn bị xóa |
| Số tiền lệch | Đúng khoảng 99%; 19 lượt chọn sai cặp số dư trong ngày, sửa ở 2.1.1 |

**API** `GET api/v2/cashflow-vouchers-management/import/gaps?bankAccountId|cashBookId`, quyền READ theo nguồn:

```ts
{ status: 'COMPLETE' | 'GAPS' | 'NO_BALANCE',
  gaps: { kind: 'OPENING' | 'BETWEEN' | 'WITHIN_DAY', fromDate, toDate, amount: number | null }[] }
```

- `amount` dương là thiếu phần thu nhiều hơn. Không xác định chắc thì trả `null`, giao diện chỉ hiện ngày, không hiện số có thể sai.
- `POST import/preview` thêm `gapsAfter` cùng cấu trúc. Dòng nghi trùng chưa tính, như `computedClosing`.
- Tính trên toàn bộ dòng của tài khoản, không lọc theo chi nhánh; lọc sẽ sinh khoảng thiếu giả. Chỉ trả ngày và số tiền lệch, không trả nội dung giao dịch.
- Hiệu năng: chỉ đọc vài cột theo tài khoản, đã có index `bank_account_id`, `cash_book_id`; tài khoản lớn nhất hiện 1.324 dòng.

## Task Breakdown

`A/` = `erp-api/src/v2/modules/cashflow-vouchers-management/`, `W/` = `erp-web/src/v2/modules/cashflow-vouchers-management/`. Mỗi task kèm test cạnh file.

### 2. API
- [x] **2.1.1** `[NEW]` `A/import/statement-gaps.ts` · DoD: hàm thuần; test đủ, thiếu giữa ngày, thiếu trong ngày, giao dịch trùng giây, ngày thu chi về lại số cũ, dòng không có số dư, thiếu đầu kỳ, bù một phần, bù đủ, `NO_BALANCE`; `amount` đúng hoặc `null` · `bunx jest statement-gaps`
- [x] **2.1.2** `[NEW]` `A/services/cashflow-statement-gap.service.ts`, `[MODIFY]` facade, controller, DTO, module · DoD: route trên, kiểm quyền theo nguồn · jest
- [x] **2.1.3** `[MODIFY]` `A/services/cashflow-import-preview.service.ts` · DoD: trả `gapsAfter` từ dòng đã có + `planImport` (thay dòng cũ khi `UPDATE`); không ghi DB · jest

### 3. Web: API client
- [x] **3.1.1** `[MODIFY]` `W/api/cashflowImportApi.ts`, `dtos/cashflowImport.dto.ts`, `queries/{cashflowManagementKeys,useCashflowImportQueries}.ts` · DoD: query theo tài khoản, key dưới `ROOT` để import và hoàn tác tự làm mới · vitest

### 4. Web: UI
- [x] **4.1.1** `[NEW]` `W/components/molecules/cashflow-statement-gaps/` (component, story, test), locale VI/EN · DoD: dùng `V2AlertBanner` tone cảnh báo; hiện 3 khoảng mới nhất, còn lại sau nút "Xem thêm"; `NO_BALANCE` là chữ phụ; đủ thì không hiện gì; lỗi tải thì báo chưa dò được · vitest
- [x] **4.1.2** `[MODIFY]` `W/drawers/cashflow-import-drawer/CashflowImportDrawer.tsx` · DoD: đặt dưới dòng "Import lần cuối", hiện ở cả hai tab; file đang 155 dòng, giữ dưới 180 · vitest
- [x] **4.1.3** `[MODIFY]` `W/components/organisms/cashflow-import-preview/CashflowImportPreviewNotices.tsx` · DoD: tiêu đề "Sau khi import vẫn thiếu"; có khoảng thiếu thì gộp với cảnh báo lệch số dư cuối để không báo hai lần cùng một việc · vitest
- [x] **4.2.1** `[MODIFY]` `W/components/molecules/cashflow-management-actions/CashflowManagementActions.tsx` · DoD: dùng `V2SplitButton` + `V2Dropdown`, theo mẫu `GarageCashflowHeaderActions`; không lặp "Tạo giao dịch" trong menu · vitest
- [x] **4.2.2** `[MODIFY]` `W/components/organisms/cashflow-import-history/` (thay `CashflowImportHistoryItem` bằng file cột), `CashflowImportDrawer.history.tsx`, `useCashflowImportQueries.ts`, locale · DoD: `DrawerSection` + `V2StandardTable` `mode="server"` 20 dòng/trang (API đã phân trang sẵn), `rowActions` cho Xem tệp và Hoàn tác; bỏ nút "Xem thêm" và `useInfiniteQuery`; đổi tài khoản thì về trang 1; lô đã hoàn tác có nhãn kèm người và giờ hoàn tác; không lưu cột vào localStorage như bảng kiểm tra; có story · vitest

### 5. QC
- [x] **5.1.1** `[MODIFY]` `erp-api/test/smoke/cashflow-vouchers-management.smoke.mjs` · DoD: 3 tài khoản NH ra `COMPLETE`; import file có đoạn hở → ra đúng khoảng; import bù → hết; hoàn tác lô bù → hiện lại; dọn hết lô thử
- [x] **5.1.2** `[MODIFY]` `erp-web/e2e/cashflow-management-write-v2.e2e.mjs` · DoD: sửa bộ chọn theo nút chính và bảng lịch sử mới; thấy cảnh báo, bù, hết cảnh báo; mobile 390×844 không tràn
- [x] **5.2.1** SKILL.md module ở hai repo, skill `erp-e2e-playwright`, walkthrough; lưu plan vào `erp-api/.agents/plans/cashflow-statement-gaps/`

## Kiểm chứng cuối

1. `SELECT current_database()` là `erp_demo`, rồi smoke và E2E (API 10004, web 5174). Dữ liệu thử hoàn tác khi xong, dòng nhập tay của E2E xóa mềm.
2. Chạy lại giả lập xóa đoạn trên dữ liệu thật bằng hàm chính thức: không bỏ sót đoạn nào có thu khác chi, và không có `amount` sai.
3. jest, vitest phạm vi module; `tsc`, eslint ở hai repo; prettier ở web.
4. Commit, push chỉ khi anh yêu cầu. API lên trước Web.

**Rollback**: chỉ thêm route đọc và trường mới trong kết quả kiểm tra, không đổi dữ liệu, nên hoàn tác code là đủ.

## Cần anh lưu ý khi duyệt

- **Anh vừa hoàn tác 2 lô BIDV thật trên `erp_demo`** lúc 17:34 và 17:35: 14 dòng (26/10 đến 03/11) và 43 dòng (04/11 đến 13/11). Hai lô này không có tệp gốc lưu lại. Dữ liệu mới xóa mềm nên vẫn khôi phục được. Plan này **không** tự khôi phục; nếu anh chỉ bấm thử thì nhắn em, em khôi phục riêng.
- **Sổ quỹ hiện chưa dò được**: 177 dòng đã import đều không có số dư. Muốn dò thì điền cột "Số dư" trong file mẫu từ lần sau.
- Cảnh báo chỉ nằm trong drawer import. Người chỉ xem trang danh sách sẽ không thấy.

Consistency Check: đạt, trừ bước tra Plane.
