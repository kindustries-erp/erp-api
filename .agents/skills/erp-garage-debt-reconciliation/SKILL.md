---
name: erp-garage-debt-reconciliation
description: Quy trình đối soát công nợ garage theo tháng giữa V1 và V2 - phiếu dịch vụ, hóa đơn, thu chi, sao kê - và xuất trang HTML mỗi phiếu một thẻ tách phần Thu và Chi để kế toán chốt Đúng, Sai, Hỏi lại, kết quả tự lưu và đọc lại được. Dùng khi được yêu cầu rà soát, đối soát công nợ garage, kiểm liên kết hóa đơn hoặc sao kê của phiếu dịch vụ, hoặc gắn lại liên kết ở V2.
---

# Đối soát công nợ garage

Skill này là quy trình. Quy tắc nghiệp vụ (bên trả, chiết khấu, hoa hồng, sao kê, đường ghi V2) nằm ở `erp-garage-debts`, đọc trước.

## 1. Chạy đối soát (chỉ đọc)

Từ thư mục `erp-api`:

```bash
TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register \
  scripts/reconcile-garage-debts.ts .env.<tenant>-<stage> --month=YYYY-MM
```

- Bắt buộc chỉ rõ file env và tháng. Phiên DB chỉ đọc, script từ chối `--apply`.
- Hóa đơn đọc ở `finance_invoices` trước, không có thì lấy ở `erp_invoices` (staging gần như chỉ có hóa đơn V1). Liên kết không còn hóa đơn ở cả hai bảng thì trang ghi "không rõ số", "Không tìm thấy hóa đơn" và chấm Sai.
- Tháng tính theo ngày hoàn thành phiếu, giờ Việt Nam. Nợ garage tính từ 2026-07-01.
- Trang ghi vào `erp-web/e2e/.artifacts/doi-soat-garage-<db>-<tháng>/index.html` (git bỏ qua). Trang có tên khách và số tiền thật: chỉ gửi link Tailscale nội bộ, không đăng ra ngoài.
- Mỗi lần chạy ra hai trang cùng thư mục: `index.html` (mỗi phiếu một thẻ, gửi link này) và `bang.html` (các bảng chi tiết, tải CSV). Hai trang dùng chung `ket-qua.json`.
- Dựng lại trang chỉ thay hai file đó, giữ `ket-qua.json` và `nhan-dinh.json`. Không xóa thư mục này khi chưa đọc kết quả: git không giữ bản nào.
- Script in `itemDiff`: chênh lệch giữa bảng Đối soát và sổ công nợ. Khác 0 là hai cách tính đã lệch nhau, tìm nguyên nhân trước khi gửi trang.
- Script tự thử link. Chỉ gửi khi in `Link: http://<IP Tailscale>:<cổng web>/...`. Báo "chưa trả đúng trang" thì kiểm web dev trước.

### Dùng trang HTML hay file Excel

Hai bên chung một bộ tính (`cashflow-garage/reconciliation/helpers/*-work-*`, KINDU-6942, KINDU-7001), nên cùng một khoản phải ra cùng kết luận, trừ hai chỗ khác ở dưới.

| Việc | Dùng |
|---|---|
| Rà cả tháng, xem căn cứ, tô màu chỗ trùng, chốt Đúng, Sai, Hỏi lại | Trang HTML |
| Kế toán điền phiếu thu chi, sao kê, hóa đơn còn thiếu rồi ghi vào hệ thống | "Đối soát trên web" trong ứng dụng (KINDU-7013, nháp tự lưu), hoặc file Excel "Đối soát thu chi & hóa đơn" |

- Trang tính tháng theo ngày hoàn thành, Excel theo ngày của phiếu: số phiếu hai bên có thể khác.
- Hai chỗ trang khác Excel: phiếu thu chi "Thẻ tín dụng" (POS) của phiếu có hóa đơn cũng phải có sao kê; phiếu đã gắn hóa đơn được coi là có xuất hóa đơn dù ô trên phiếu chưa tick.
- Không gọi dịch vụ xuất Excel từ script: nó lưu một lô vào DB. Đổi quy tắc tính thì sửa ở helper chung, không chép sang script.

## 2. Trang có gì

Mỗi tháng có ba trang, chuyển qua lại bằng link ở đầu trang, dùng chung kết quả chốt:

| Trang | Dùng khi |
|---|---|
| `excel.html` (KINDU-7004) | Xem như file Excel: sáu sheet ở dưới (Đối soát, Thông tin phiếu, Thu chi, HĐ đầu ra, HĐ đầu vào, Sao kê) |
| `index.html` | Rà từng phiếu theo thẻ, có tô màu chỗ trùng và nhận định |
| `bang.html` | Tải CSV, xem lý do chấm liên kết |

**`excel.html`** đọc lại sáu sheet từ chính hàm tạo file Excel (`sheets.ts`, chỉ trong bộ nhớ), nên cột, chữ cái cột và cách tính theo file Excel. Thêm hoặc đổi cột ở `WORK_COLUMNS` thì trang tự theo.

- Nút ▾ ở tiêu đề để lọc theo giá trị và sắp xếp; hàng Tổng tính theo các hàng đang hiện. Tổng "Còn lại" đã trừ khoản dư, nên có thể nhỏ hơn tổng phần còn nợ.
- Bấm mã thu chi, sao kê, hóa đơn, phiếu thì nhảy sang đúng hàng ở sheet kia; nút Quay lại của trình duyệt đưa về chỗ cũ.
- Sheet Đối soát thêm ba cột cuối: Nhận định, Anh chốt, Ghi chú của anh, ở hàng đầu mỗi phiếu.
- Chỉ để xem và chốt. Bỏ các cột vàng dùng để điền phiếu mới; muốn điền rồi tải lên thì dùng file Excel.

Phần dưới mô tả `index.html` và `bang.html`.

### Trang theo phiếu (`index.html`)

Mở ra là nhóm "Cần xem". Trên cùng là bảng, có hai cách xem; bấm mã phiếu để xuống thẻ:

- **Đối soát theo khoản** (mặc định, KINDU-7001): mỗi khoản phải thu, phải trả một hàng, giống sheet Đối soát của Excel: kết luận, phải thu trả, phiếu thu chi, sao kê, hóa đơn, còn lại. Nhiều chứng từ thì thêm hàng nền xám bên dưới, số phải thu trả và kết luận chỉ ở hàng đầu. "dùng 7.413.051" là phần chứng từ dùng cho khoản này, khi khác tổng của chứng từ.
- **Tổng hợp theo phiếu**: mỗi phiếu một dòng.

Lọc theo Kết luận (Khớp, Còn phải thu, Còn phải trả, Thu dư, Chi dư, Thiếu sao kê, Thiếu hóa đơn, Chưa có công nợ) và Hạng mục; thẻ bên dưới lọc theo. Bấm một bộ lọc này khi đang ở "Cần xem" thì trang chuyển sang tìm trong cả tháng. Số trên nút là số khoản.

Mỗi thẻ có:

| Phần | Nội dung |
|---|---|
| Bảng theo khoản | Các hàng Đối soát của phiếu này, đứng đầu thẻ. Thay bảng "Khoản phải trả" cũ |
| Thu | Phải thu, đã thu, thiếu, dư (có bảo hiểm thì tách khách và bảo hiểm). Mỗi phiếu thu một hàng, ba cột: phiếu thu, sao kê, hóa đơn |
| Chi | Phải trả, đã chi, thiếu, dư, tiền chi chưa trừ khoản nào, và bảng phiếu chi |
| Hóa đơn đã cấn | Số hóa đơn đã cấn vào từng khoản và số còn thiếu (`modules/debt-invoices-garage`). "chưa cấn" không có nghĩa là chưa xuất hóa đơn; tình trạng xuất xem ở cột hóa đơn của thẻ. Phiếu không xuất hóa đơn ghi "Không xuất" |
| Dòng vàng | Điểm cần xem, nằm đúng phần Thu hoặc Chi |
| Cuối thẻ | Anh chốt và ghi chú, một lần cho cả phiếu |

- Lọc theo nhóm: Hóa đơn, sao kê; Thiếu hóa đơn; Phải thu lệch; Phải trả lệch; Không yêu cầu hóa đơn; Không vướng. Một phiếu có thể ở nhiều nhóm.
- **Trạng thái phiếu** (KINDU-6744): badge ở đầu thẻ và trong bảng tổng hợp, hàng lọc "Trạng thái" riêng, kết hợp được với lọc theo nhóm.

| Badge | Khi nào |
|---|---|
| Đã chốt | Người dùng chọn Đúng |
| Đang xử lý | Người dùng chọn Sai hoặc Hỏi lại |
| Chưa chốt | Chưa chọn, hoặc chỉ mới "Đã xem" |

  Phiếu Đã chốt rời nhóm "Cần xem"; bấm "Đã chốt" để xem lại. "Đã chốt x/y" chỉ đếm phiếu chọn Đúng. Agent xử lý xong phiếu Đang xử lý thì cập nhật nhận định và báo người dùng bấm Đúng, không tự sửa `ket-qua.json`. Phiếu Đã chốt mà số liệu đổi sau đó thì báo để người dùng xem lại. Cách suy ra: `statusOf` ở `card.js`. Trang bảng vẫn lọc theo "Anh chốt".
- **Tô màu thông tin trùng** (KINDU-6692): mỗi loại một màu và một ký hiệu, giống nhau ở đầu thẻ, phiếu thu, sao kê, hóa đơn và trong nội dung chuyển khoản. Nút "Tô màu" ở đầu trang bật tắt, trình duyệt nhớ lựa chọn.

| Ký hiệu | Màu | Nghĩa |
|---|---|---|
| BS | Vàng | Biển số trùng phiếu, kể cả khi viết cách quãng (`51D 932 69`) |
| MP | Tím | Mã phiếu trùng; `-CopyN` so theo mã gốc |
| = | Xanh lá | Bằng số tiền phiếu thu. Nhiều hóa đơn có tổng bằng phiếu thu thì tô cả các hóa đơn đó |
| PT | Viền xanh lá | Tiền hóa đơn bằng số phải thu, phiếu thu chưa có hoặc mới thu một phần |
| HĐ | Cam | Số hóa đơn có trong nội dung sao kê (đúng luôn số tiền, hoặc có chữ "HD" đứng trước) |
| T | Hồng | Tên khách trùng; tên bảo hiểm, người mua phải có ở cả sao kê và hóa đơn |
| ≠ | Viền đỏ | Biển số hoặc mã phiếu khác với phiếu dịch vụ |

  Dưới mỗi bộ phiếu thu, sao kê, hóa đơn có dòng tóm tắt Trùng, Lệch, Không thấy trùng. Tô màu chỉ để dễ nhìn, không thay kết luận ở mục 3: dòng chuyển vốn nội bộ vẫn có thể trùng đủ biển số và số tiền. Quy tắc: `helpers/reconciliation-highlight.rules.ts` (có spec); màu và chữ: `card.css`, `card-marks.ts`. Trang bảng chưa có tô màu.
- **Nhận định:** đọc xong các dòng cần xem thì ghi kết luận vào `nhan-dinh.json` cạnh trang, dạng `{"<mã phiếu>": ["<tiêu đề ngắn>", "<căn cứ và việc cần làm>"]}`, rồi chạy lại script. Nhận định thay lý do chấm tự động của hóa đơn và sao kê; điểm thiếu, dư tiền vẫn tự hiện. File có dữ liệu thật, không commit. Viết lại nhận định khi số liệu đổi.
- Người dùng muốn trang gọn: đưa nhóm và nhận định trước, không bắt đọc hết các bảng.

### Trang bảng (`bang.html`)

| Tab | Nội dung |
|---|---|
| Phiếu dịch vụ | Yêu cầu và tình trạng hóa đơn, tiền phiếu, số và tiền từng hóa đơn, từng phiếu thu; KH, BH, phải trả: số phải thu/trả, đã thu/chi, thiếu, dư |
| Công nợ | Mỗi khoản của mỗi bên một dòng (KH, BH, vật tư kho, từng NCC, hoa hồng), kèm phiếu thu chi đã trừ vào khoản đó |
| Hóa đơn | Số, nội dung, số tiền hóa đơn; phiếu thu và sao kê đã trả hóa đơn đó; đã có ở V2 chưa, căn cứ; hóa đơn ghi đúng mã phiếu mà chưa gắn |
| Thu và sao kê | Nội dung và số tiền của phiếu thu, hóa đơn nó trả và dòng sao kê đang gắn, đặt cạnh nhau |
| Sao kê chưa dùng | Tiền vào có biển số xe của phiếu nhưng chưa phiếu thu nào dùng |
| Phiếu chi | Loại chi, người nhận, nội dung, số tiền; chưa chấm |
| Đối soát | Như bảng đầu trang, đủ cột để tải CSV |
| Thu chi trong kỳ, HĐ đầu ra, HĐ đầu vào, Sao kê trong kỳ | Mọi chứng từ có ngày trong tháng, cộng chứng từ của các phiếu trong tháng (KINDU-7002): đã dùng, còn lại, thuộc phiếu nào |

**Bốn bảng chứng từ trong kỳ** chỉ để tra, không có ô chốt:

- Tình trạng: Chưa gắn, Dùng một phần, Đã dùng hết, Dùng vượt, Không xét (chuyển nội bộ, hóa đơn hủy, phiếu chưa thanh toán). "Dùng vượt" phải xem ngay.
- "Đã dùng" tính trên cả DB, nên chứng từ của phiếu tháng khác không bị ghi là chưa gắn. File Excel chỉ tính trong file.
- "Chưa gắn" chưa phải là sai: sao kê và hóa đơn đầu ra có cả phần không thuộc garage; hóa đơn đầu vào chỉ để tra cứu, đã bỏ hóa đơn VinFast.
- Sao kê trong kỳ mà chưa gắn thì xét theo quy tắc ở mục 4, không ghép chỉ vì trùng số tiền.
- Quy tắc: `helpers/reconciliation-document.rules.ts` (có spec). Dữ liệu: `work.ts`; các bảng: `work-rows.ts`, `card-items.ts`.

Hóa đơn và phiếu thu được ghép theo cấn trừ V2 hoặc V1; chưa cấn trừ thì ghép theo đúng số tiền trong cùng phiếu dịch vụ (`match.ts`). Ghép chỉ để xem, không phải căn cứ chấm.

**Phiếu thiếu hóa đơn:** bảng Phiếu dịch vụ có bộ lọc Hóa đơn. "Yêu cầu HĐ" lấy từ ô "Khách muốn xuất hóa đơn" (`quote_detail.hasVatInvoice`). Nhóm "Không yêu cầu, chưa xuất" không có nghĩa là không phải xuất: hệ thống không biết nghĩa vụ thuế, kế toán chọn Sai ở phiếu đúng ra phải xuất. Hóa đơn đã xóa, hủy hoặc bị thay thế tính là chưa xuất.

**Từng chỉ tiêu:** Đạt, Không đạt, Không xét; bấm vào ô để xem số đã so. Các bộ lọc khác nhóm kết hợp được với nhau.

**Công nợ theo bên:** lấy từ `debts_garage`, thiếu và dư tính riêng từng khoản, không bù qua lại. "Có thể trừ nhầm khoản" là khi cùng phiếu, cùng chiều có khoản thiếu đúng bằng khoản dư (`reconciliation-debt.rules.ts`). "Chi chưa trừ khoản nào" là phần phiếu chi không có trong `debt_allocations_garage`. Tiền dư không tính là Không đạt.

**Ghim phiếu:** bấm mã phiếu thì mọi bảng chỉ hiện phiếu đó. Phiếu trước, Phiếu sau đi theo thứ tự và bộ lọc của bảng Phiếu dịch vụ. Link giữ bảng và phiếu đang ghim (`#saoke/<mã phiếu>`).

### Chốt kết quả

Trang theo phiếu chốt cho cả phiếu, cùng khóa với bảng Phiếu dịch vụ. Trang bảng có thêm ô chốt từng dòng và cột **Hệ thống chấm** (mục 3).

- Lựa chọn tự lưu vào `ket-qua.json` cạnh trang, qua plugin `erp-web/vite/review-store.plugin.ts`. Plugin chỉ có ở web dev và chỉ nhận thư mục `doi-soat-*`. Không ghi DB.
- Mất mạng thì trang giữ trong trình duyệt và tự gửi lại. Nhiều máy cùng mở được; cùng một dòng thì lần lưu sau được giữ. Máy đang mở phải tải lại trang mới thấy lựa chọn của máy khác.
- Trang không có đăng nhập: ai có link đều chốt được, file không ghi tên người chốt.
- "Đã xem" là ô tick của bản cũ, chưa phải là chốt.
- Đổi mã lựa chọn thì sửa cả `CHOICES` ở `page.ts` và `card-page.ts`, `statusOf` ở `card.js`, `VERDICT` ở `review.ts` và `VERDICTS` ở plugin.

## 3. Cách chấm

Code: `src/v2/modules/debt-diagnosis-garage/helpers/reconciliation-grade.rules.ts` (kết luận từng dòng) và `reconciliation-check.rules.ts` (từng chỉ tiêu, tình trạng hóa đơn), đều có spec. Đổi cách chấm thì sửa ở đó, không sửa trong trang.

| Kết luận | Hóa đơn | Sao kê |
|---|---|---|
| Đúng | Khớp mã phiếu hoặc biển số, tổng hóa đơn bằng tiền phiếu | Nội dung có biển số, mã phiếu, hoặc số hóa đơn kèm đúng số tiền |
| Cần xem | Biển số khác, lệch tổng, bị điều chỉnh, chỉ khớp số tiền | Chỉ khớp tên người trả hoặc số tiền; nội dung ghi biển số khác |
| Sai | Đã hủy, bị thay thế, gắn nhiều phiếu, không khớp gì | Dòng chuyển vốn nội bộ; phiếu thu dùng vượt số tiền của dòng |
| Thiếu | Có VAT mà chưa gắn hóa đơn | Phiếu có hóa đơn, đã thu mà chưa gắn sao kê |

- Mã `-CopyN` được so theo mã gốc.
- "Cần xem" chưa phải là sai. Đọc nội dung, tên người mua, tổng nhiều hóa đơn rồi ghi rõ căn cứ khi báo.
- Dòng nội bộ: trang gợi ý dòng gốc cùng số tiền nếu có. Kiểm lại nội dung trước khi dùng.

## 4. Thứ tự đối soát

1. Kiểm "Sao kê có đến" trên trang. Tháng có tiền về sau ngày đó thì chưa kết luận là chưa thu.
2. Phiếu: số phiếu, tiền phiếu, đã thu, còn phải thu V1 so V2. Lệch thì tìm nguyên nhân trước khi xét liên kết.
3. Phiếu "Phải xuất, chưa xuất" và "Không yêu cầu, chưa xuất": gửi kế toán chốt phiếu nào còn phải xuất hóa đơn.
4. Hóa đơn, rồi sao kê: xử lý Sai, Thiếu, Cần xem. Dòng Đúng vẫn soi vài dòng để thử cách chấm.
5. Còn phải trả: xem phiếu "Có thể trừ nhầm khoản" trước. Phiếu chi gộp cả vật tư và hoa hồng thường bị trừ hết vào vật tư kho, nên hoa hồng vẫn hiện còn nợ. Kế toán xác nhận trước khi coi là nợ thật. Tiếp đó, lệch V1 thường là chiết khấu hoặc hoa hồng (`erp-garage-debts` mục 3 và 4). Script chưa tính phải trả theo V1.
   - Quẹt POS (chốt 2026-12-31): tiền chỉ về BIDV đuôi 3168, nội dung "TT POS …" không có tên khách hay biển số, nên khớp theo số tiền và ngày rồi hỏi lại người quẹt. Một lần quẹt có thể gộp nhiều phiếu hoặc cộng phí 2%. Phiếu thu ghi phương thức "Thẻ tín dụng". Phiếu có bảo hiểm thì phải chỉ rõ bên trả là khách, không thì hệ thống trừ vào phần bảo hiểm.
   - Phiếu thu đã hủy, kể cả ghi chú trong đó, không phải bằng chứng khách đã trả: chỉ nêu là dấu vết cần hỏi.
   - Tiền vào tài khoản anh Vương và khoản Sơn ứng: theo `erp-garage-debts` mục 4 và 5.
6. Báo số Đúng, Cần xem, Sai, Thiếu, kèm link trang. Danh sách cần kế toán xác nhận để riêng.
7. Người dùng báo soát xong: chạy lại lệnh ở mục 1, thêm `--ket-qua`. Lệnh này đọc `ket-qua.json`, in số đã chốt theo bảng, các dòng Sai, Hỏi lại, có ghi chú, và dòng người chốt Đúng mà hệ thống chấm Sai hoặc Thiếu. Xử lý các dòng đó trước.

## 5. Gắn lại ở V2

Chỉ làm khi người dùng đã duyệt danh sách và cho ghi đúng DB đó. Theo `erp-garage-debts` mục 6 và 7. Riêng việc gắn từ kết quả đối soát:

- Chỉ gắn dòng người dùng chốt **Đúng**: chốt ở phiếu áp dụng cho mọi hóa đơn và phiếu thu của phiếu đó, trừ dòng chốt riêng ở trang bảng hoặc có ghi chú khác. Hệ thống chấm Đúng mà chưa ai chốt thì hỏi. Dòng Sai dùng dòng gốc nếu người dùng đồng ý, không chép từ V1.
- Chốt trên trang là xác nhận dữ liệu, không phải cho phép ghi DB. Vẫn trình plan và chờ OK.
- Hóa đơn: `CaseLinkedInvoiceCommandService.link`. Phiếu OJ có thể đổi cờ công nợ khi gắn hóa đơn.
- Sao kê: `GarageVoucherManagementLinkService.link`. Cấn trừ: `NetoffFlowCommandService.apply`; dòng sao kê cấn đủ tự chuyển sang Có HĐ.
- Cấn trừ chỉ làm mới bút toán dòng tiền đã có, không tạo mới. Gắn hóa đơn có thể dựng bút toán phiếu dịch vụ nếu DB đó bật trừ kho theo phiếu (`GARAGE_CASE_STOCK_ISSUE_FROM`): kiểm trước khi ghi.
- Không chạy lại `v1-migration` garage để lấy liên kết: nó đưa cả liên kết sai trở lại.
- Sau khi ghi: chạy lại script. Cột V2 phải là "Đã gắn", còn phải thu và phải trả không đổi so với trước.

## 6. Hóa đơn đầu vào

Phiếu dịch vụ không xuất hóa đơn thì chi phí cũng không có hóa đơn đầu vào (chốt 2026-12-30, `erp-garage-debts`): bảng theo khoản không báo "Thiếu hóa đơn", không tính là thiếu. Chỉ xét hóa đơn đầu vào cho phiếu có xuất hoặc phải xuất hóa đơn.

Khi tìm hóa đơn đầu vào cho một khoản chi (chốt 2026-12-30):

- Bỏ qua mọi hóa đơn mua của VinFast (`seller_name` có "VINFAST"): garage không liên quan VinFast. Không đưa vào danh sách gợi ý, kể cả khi tên hàng giống hệt.
- Tìm theo tên hàng trên dòng hóa đơn, bỏ dấu và thay `_` bằng khoảng trắng. Không dựa vào mã hàng trên phiếu dịch vụ: mã này hay sai, một mã dùng cho nhiều mặt hàng.
- Tên khớp mà giá hoặc ngày mua lệch thì chỉ nêu để tham khảo, không gắn.

Script chỉ đọc hóa đơn đầu ra (`linkType = 'OUT'`). Code cho gắn cả hóa đơn đầu vào (`IN`, V1 và V2) nhưng `erp_greenway_production` ngày 2026-12-28 chưa có liên kết `IN` nào: 197 liên kết V1 đều là `OUT`, `invoice_item_links_garage` và `proc_orders_garage` trống. Phần Chi vì vậy chưa có căn cứ hóa đơn; muốn có thì cấn hóa đơn đầu vào vào khoản thợ ngoài. Hóa đơn đầu vào không ghi mã phiếu và hiếm khi ghi biển số, nên không ghép theo số tiền: một số tiền thường trùng nhiều hóa đơn không liên quan.

## 7. Lần chạy gốc

`erp_greenway_production`, tháng 7/2026, chạy 2026-12-28 (KINDU-6591): 52 phiếu, còn phải thu 15.611.090 ở cả V1 và V2, còn phải trả V2 30.270.370; 27 liên kết hóa đơn (24 đúng, 3 cần xem); 19 phiếu thu có sao kê 115.278.937 (11 đúng, 7 cần xem, 1 sai). V2 chưa gắn liên kết nào. Phải trả: hoa hồng còn thiếu 30.270.370 ở 9 phiếu, cả 9 phiếu đều có vật tư kho dư đúng số đó; tiền chi chưa trừ khoản nào 7.150.332 ở 4 phiếu.
