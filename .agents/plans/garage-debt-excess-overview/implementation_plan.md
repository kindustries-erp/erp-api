# Thu dư, chi dư ở Tổng quan công nợ garage V2 (KINDU-4960)

`Structure: /erp-api-structure + /erp-ui-structure` · `Track: feature nhỏ` · Slug: `garage-debt-excess-overview` · `Demo: chưa dựng, là bước 1.1.1`

## Context

Tổng quan công nợ garage V2 hiện còn phải thu, còn phải trả và chênh lệch, nhưng không cho biết khoản nào đã thu hoặc chi quá số phải thu, phải trả. V1 có hai số này. Mục tiêu: thêm vào V2, tính từ sổ nợ V2 (`debts_garage`), không chép công thức V1, và bấm vào xem được đúng các phiếu tạo ra số đó.

Anh đã chọn:
- Tách **Chi dư** và **Chi vượt phần NCC** thành hai số.
- Bấm vào số thì mở danh sách phiếu.

## Định nghĩa

Tính từng dòng nợ, dư khoản này không bù thiếu khoản khác. Cùng phạm vi với tổng quan: dòng còn hiệu lực, không bị loại khỏi công nợ, từ 01/07/2026, theo chi nhánh nếu có chọn.

| Số | Cách tính | `erp_demo`, 27/12/2026 |
| :--- | :--- | ---: |
| Thu dư | Đã thu − phải thu, khi lớn hơn 0 | 3.249.660 đ, 5 phiếu |
| Chi dư | Đã trả − phải trả, khi lớn hơn 0, trừ nhóm bên dưới | 6.102.860 đ, 8 phiếu |
| Chi vượt phần NCC | Phần chi quá ở dòng NCC của phiếu có dòng hoa hồng | 54.202.935 đ, 18 phiếu |

**Dễ hiểu:** phiếu A phải trả NCC 10 triệu, hoa hồng 2 triệu, đã chi NCC 12 triệu. Phần 2 triệu có thể là hoa hồng ghi nhầm cho NCC, nên hiện ở "Chi vượt phần NCC" và hoa hồng vẫn còn nợ 2 triệu. Phiếu B không có hoa hồng, phải trả 3 triệu, đã chi 4 triệu, nên "Chi dư" 1 triệu.

**Công thức kiểm:** `phát sinh − đã thu/trả + thu dư/chi dư = còn nợ`. "Đã trả" hiện đã bỏ phần chi vượt NCC nên công thức vẫn đúng.

**Sẽ khác V1** (thu dư 113.801.046 đ, 19 phiếu; chi dư 5.643.360 đ, 5 phiếu, số ghi lúc tạo task). Hai bên dùng nguồn khác nhau. Em chưa đối chiếu từng phiếu; bước 3.1.2 sẽ liệt kê nguyên nhân, nhất là chênh lệch lớn ở thu dư.
Cột Thu dư, Chi dư ở danh sách phiếu dịch vụ cũng có thể lệch, vì phiếu KGara ở đó đọc cấn trừ V1. Đợt này không sửa cột đó.

## Phạm vi

**Trong đợt:** API tổng quan, API danh sách phiếu, giao diện Tổng quan. Không migration, không ghi dữ liệu.
**Ngoài đợt:** chuyển tiền chi vượt sang hoa hồng, hoàn tiền thu dư, file Excel, tooltip trên tab, V1, production.

## Giao diện

Hàng mới nằm giữa ba thẻ tổng và "Tuổi nợ theo mốc":

```
Còn phải thu        Còn phải trả        Chênh lệch thu – trả
------------------------------------------------------------
Thu, chi vượt số phải thu, phải trả
[ Thu dư          ] [ Chi dư          ] [ Chi vượt phần NCC      ]
[ 3.249.660 đ     ] [ 6.102.860 đ     ] [ 54.202.935 đ           ]
[ 5 phiếu         ] [ 8 phiếu         ] [ 18 phiếu · Kiểm hoa hồng]
```

- Bấm thẻ mở ngăn bên phải: số phiếu, biển số, đối tượng, ngày tính nợ, phải thu/trả, đã thu/trả, số dư. Mặc định số dư lớn nhất lên đầu. Có tìm kiếm và phân trang.
- Số bằng 0 thì thẻ vẫn hiện nhưng không bấm được.
- Mobile: thẻ xếp dọc. Có đủ tiếng Việt và tiếng Anh.

Quy trình yêu cầu trang demo HTML trước khi duyệt, nhưng chế độ plan không cho ghi file. Vì vậy sau khi duyệt em dựng demo trước, gửi link Tailscale và **chờ anh xem bố cục rồi mới viết giao diện**. Phần API làm trong lúc chờ.

## Cách sửa

**API** (`erp/erp-api/src/v2/modules/cashflow-garage/`)
- `helpers/garage-debt-sql.helper.ts`: tách phần đang nằm trong `LEDGER_COUNTED_PAID_SQL` thành `LEDGER_SUPPLIER_EXCESS_SQL`, rồi thêm `LEDGER_OVERPAID_SQL`. Kết quả "đã trả" giữ nguyên.
- `helpers/ledger-analytics.helper.ts`: `ledgerTotalsQuery` thêm tổng tiền và số phiếu của từng loại, không thêm truy vấn.
- `helpers/garage-debts-analytics.mapper.ts`, `dto/garage-debts-analytics.types.ts`, `controllers/debts-garage.controller.ts`: thêm `overCollected`, `overPaid`, `supplierExcess` và `…Count`.
- API mới `GET debts/overview/excess/:kind/cases`, `kind` là `over-collected`, `over-paid` hoặc `supplier-excess`; giá trị khác trả 400. Quyền và chi nhánh giống API tổng quan. Thêm `helpers/ledger-excess.helper.ts` và `services/debt-excess-cases.service.ts` theo mẫu `ledger-horizon.helper.ts`, `time-horizon-cases.service.ts`. Mỗi dòng một phiếu, chỉ cộng các dòng nợ có dư, nên tổng danh sách bằng số trên thẻ.

**Web** (`erp/erp-web/src/v2/`)
- `core/debts/`: thêm trường không bắt buộc vào `DebtAnalyticsSummary` (API cũ chưa có thì ẩn hàng), component `DebtExcessGrid` theo mẫu `DebtHorizonGrid`, nhãn VI/EN.
- `modules/debts-garage/`: gọi API mới, drawer `debt-excess-drawer` theo mẫu `debt-horizon-drawer`, nối vào `DebtsOverviewTab.tsx`, `useGarageDebtsDrawerParams`, `GarageDebtsListPage.hook.ts`.

## Task

Sau khi duyệt: lưu plan vào `erp/erp-api/.agents/plans/garage-debt-excess-overview/`. Trên Plane dùng lại KINDU-4960, thêm task con, gắn cycle 29/12–02/01 trước khi sửa code.

- [x] 1.1.1 Trang demo HTML, soát 1440/390, sáng và tối; gửi link, chờ anh xem bố cục.
- [x] 1.2.1 API tổng quan: sáu trường mới, spec.
- [x] 1.2.2 API danh sách phiếu: service, DTO, spec.
- [x] 2.1.1 Hàng thẻ `DebtExcessGrid`, test, story (sau khi anh xem demo).
- [x] 2.1.2 Drawer danh sách phiếu, nối vào Tổng quan, test.
- [x] 3.1.1 Smoke API và E2E, gửi trang HTML lưu đồ.
- [x] 3.1.2 Đối chiếu số với V1, ghi nguyên nhân lệch.
- [x] 3.1.3 Cập nhật skill `debts-garage`, `debts-core`, `erp-e2e-api-smoke`; AFFiNE nếu có note; `/sync-agents`; `/erp-local-changes-audit`.

Xong hết thì đóng KINDU-4960, và KINDU-4947 nếu không còn task con mở.

## Verification

| Điều cần đạt | Cách kiểm |
| :--- | :--- |
| Số đúng định nghĩa | Smoke `garage-debts-v2.smoke.mjs`: kiểm công thức ở cả hai chiều; so với truy vấn SQL chỉ đọc |
| Thẻ khớp danh sách | Smoke: tổng tiền và số phiếu của ba `kind` bằng API tổng quan |
| Lọc chi nhánh đúng | Smoke `garage-v2-branch-scope.smoke.mjs`, thêm API mới |
| Không đổi số cũ | So kết quả chín trường hiện có trước và sau khi sửa |
| Trường hợp biên | Spec: phải trả bằng 0 mà đã chi; phiếu có hoa hồng; một phiếu bên dư, bên thiếu; `kind` lạ trả 400 |
| Giao diện | E2E desktop và mobile: thẻ, mở drawer, tìm kiếm, tải lại trang vẫn mở đúng drawer |

- Chạy `bunx jest` cho `cashflow-garage`, `bunx vitest --run` cho `core/debts` và `debts-garage`, type-check cả hai repo.
- Smoke và E2E chỉ chạy trên `erp_demo` (xác nhận bằng `SELECT current_database()`), tài khoản `ai-test-*`, chỉ đọc. Ảnh che dữ liệu khách hàng.
- Cổng 10003 và 5173 anh đang tự chạy; em hỏi trước nếu cần khởi động lại.
- Giao API trước, web sau. Commit và push chỉ làm khi anh yêu cầu. Rollback: revert commit ở từng repo.

Consistency Check: đạt, trừ trang demo chưa có như đã ghi ở trên.

## Kết quả (27/12/2026, `erp_demo`)

- API: jest `cashflow-garage`, smoke `garage-debts-v2` 57/57, `garage-v2-branch-scope` 34/34. Web: vitest và E2E `garage-debt-excess` 12/12.
- Trang E2E: `erp-web/e2e/.artifacts/garage-debt-excess/index.html`.

### Đối chiếu V1

Thu dư: V1 22.037.014 đ, V2 3.249.660 đ, đều 5 phiếu. Lệch chủ yếu do một khoản thu 19.442.754 đ ghi ở V1 ngày 18/12, sau khi chuyển dữ liệu (`1-0038`), và hai phiếu V2 có số phải thu thấp hơn (`9-0051`, `2-0016`).

Chi dư, tính lại theo từng phiếu bằng công thức V1:

| Phiếu | V1 | V2 | Vì sao |
| :--- | ---: | ---: | :--- |
| `09-0025` | 4.406.000 | 0 | V1 có chi phí 670.000 và khoản chi 5.076.000; V2 không có dòng phải trả nên khoản chi không vào công nợ |
| `11-0022` | 1.998.400 | 377.400 | V2 xếp vào Chi vượt phần NCC; chưa rõ hết phần còn lại |
| `07-0022` | 145.000 | 650.000 | V1 cộng cả phiếu; V2 tính từng khoản |
| `07-0061` | 0 | 2.317.500 | V2 có một khoản phải trả bằng 0 nhưng đã chi |
| `10-0017` | 0 | 376.000 | V2 tính từng khoản |
| `10-0015` | 0 | 50.000 | V2 có một khoản phải trả bằng 0 nhưng đã chi |
| `09-0056`, `10-0012`, `10-0055`, `07-0006` | bằng V2 | 2.709.360 | Khớp |
