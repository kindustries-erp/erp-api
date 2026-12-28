# Đã thanh toán, Còn phải thanh toán và Thu dư trên báo giá, quyết toán

`Structure: /erp-api-structure + /erp-ui-structure` · `Track: V2` · `Plane: Story mới, module garage-case-collection-split` · `Trang E2E: garage-case-print-payment (mới)`

`Demo: chưa có trang riêng.` Chế độ plan không cho ghi file, nên mẫu sau khi sửa nằm ngay trong plan.

## Context

Đợt KINDU-6550 đã tính Còn phải thu và Thu dư riêng khách, bảo hiểm ở danh sách và tab Tài chính. Bản in chưa theo.

**Đính chính:** tin trước em nói cả báo giá lẫn quyết toán in sai số còn lại. Đọc code thì không phải vậy:

| Mẫu (bản in và Excel) | Hiện tại |
| :--- | :--- |
| Báo giá, xe thường | Có "Đã TT", "Còn phải TT". Khách trả dư thì in số âm. `erp_demo` có 1 phiếu: `GR-PDV2607-0018-Copy1`, âm 21.600 |
| Báo giá, xe bảo hiểm | Không in số đã thu, còn lại |
| Quyết toán lệnh, mọi xe | Không in số đã thu, còn lại |

Anh đã chọn: sửa số âm và thêm các dòng này vào hai mẫu còn lại.

## Sau khi làm

**Báo giá xe thường.** Phiếu 2.484.000, khách trả 2.505.600:

```
Tổng cộng:     2.484.000
Đã TT:         2.505.600
Còn phải TT:           0     (trước: -21.600)
Thu dư:           21.600     (chỉ in khi có dư)
```

**Báo giá xe bảo hiểm và Quyết toán lệnh.** Thêm dòng vào bảng chia cuối trang. Ví dụ khách trả dư 260.000, bảo hiểm chưa trả:

```
               Nội bộ   Khách hàng   BH thanh toán   Tổng thành
Thành tiền        0      ...          ...             ...
Thuế              0      ...          ...             ...
Tổng cộng         0      2.000.000    2.160.000       4.160.000
Đã TT             0      2.260.000            0       2.260.000   mới
Còn phải TT       0              0    2.160.000       2.160.000   mới
Thu dư            0        260.000            0         260.000   mới, chỉ in khi có dư
```

Bên bảo hiểm nhận tờ này sẽ thấy khách đã trả bao nhiêu.

## Quy tắc số liệu

1. **Từng bên** lấy theo sổ công nợ khi sổ khớp tổng phiếu, khớp số đã thu, và số gốc mỗi bên khớp dòng "Tổng cộng" đang in (lệch tối đa 1 đồng). Không lấy theo người trả trên phiếu thu, vì có phiếu cũ ghi nhầm bên.
2. **Phiếu chưa thu đồng nào:** Đã TT bằng 0, Còn phải TT bằng "Tổng cộng" của từng bên. Đây là trường hợp của phần lớn báo giá chưa hoàn thành.
3. **Đã thu nhưng sổ không dùng được:** chỉ điền cột Tổng thành, cột Khách hàng và BH in "—" để không in số đoán. Số tổng tính Tổng cộng trừ Đã TT, không âm.
4. **Xe thường:** khách trả toàn bộ, nên cột Khách hàng bằng cột Tổng thành.
5. **Đang sửa phiếu rồi in:** tổng đang nhập khác sổ thì tự rơi về quy tắc 2 hoặc 3.
6. Tiền bằng chữ vẫn là Tổng cộng như hiện nay.

Trên `erp_demo`, trong 106 phiếu bảo hiểm đã hoàn thành: 63 phiếu in được đủ từng bên, 7 phiếu sổ lệch tổng và 36 phiếu chưa có khoản nợ sẽ theo quy tắc 2 hoặc 3.

## Cách sửa

**DB:** không đổi, không migration.

**API** (`erp-api/src/v2/modules/cases-garage/`)
- `helpers/case-receivable-ledger.sql.ts`: câu `RECEIVABLE_LEDGER_BY_CASE_SQL` trả thêm số gốc và phần dư của bảo hiểm (phần của khách lấy tổng trừ ra). Không đụng biểu thức SQL của danh sách, nên tốc độ danh sách giữ nguyên.
- `rules/case-receivable-ledger.rules.ts`: thêm hàm trả `{ due, paid, outstanding, overCollected }` từng bên, null khi sổ không dùng được. `legacy-source/legacy-case.reader.ts` đọc cột mới.
- `services/case-detail-query.service.ts`: chi tiết phiếu trả thêm trường `payerCollection`. Chỉ thêm, không đổi trường cũ.
- Mới `export/repair-quote/repair-quote-payment.model.ts`: hàm thuần áp 6 quy tắc trên. `repair-quote.model.ts` và `repair-quote-insurance.model.ts` gọi hàm này.
- Excel: `repair-quote-sheet.builder.ts`, `repair-quote-insurance-sheet.builder.ts`, `insurance-settlement-sheet.builder.ts` in dòng mới. File cuối đang 254 dòng, nên phần bảng chia dùng chung của hai mẫu tách sang file riêng.

**Web** (`erp-web/src/v2/core/cases-garage/`)
- Kiểu `GarageCaseDetail` thêm `payerCollection`.
- Mới `components/garage-case-print/garageCasePrintPayment.helper.ts`: cùng quy tắc với API. `garageCasePrint.helper.ts` (255 dòng), `garageCaseInvoicePrint.helper.ts`, `garageInsuranceSettlementPrint.helper.ts` gọi hàm này thay phép trừ hiện tại.
- `GarageRepairQuotePrintFooter.tsx`: thêm dòng Thu dư. `GarageInsuranceSettlementPrintTotals.tsx`: thêm ba dòng, dùng chung cho hai mẫu.
- Nhãn tiếng Việt và tiếng Anh ở `garageCasePrint.locale.ts`; test và story.

**Ngoài đợt:** V1; Lợi nhuận dự kiến; bố cục khác của mẫu; 9 phiếu sổ lệch chờ kế toán; staging, production.

**Tiền lệ:** KINDU-6550 (quy tắc theo sổ), KINDU-5916 với các task 5919, 5920, 5923, 5924 (mẫu in bảo hiểm, Excel quyết toán). Tạo Story mới, ghi liên quan hai mục này.

## Task

Sau khi anh duyệt: tạo Story và task trên Plane, chép plan vào `erp-api/.agents/plans/garage-case-print-payment/`, rồi mới sửa code.

- [x] 2.1.1 API: số liệu từng bên từ sổ và trường `payerCollection`, spec.
- [x] 2.1.2 API: hàm tính ba dòng, nối vào hai model, spec.
- [x] 2.1.3 API: ba mẫu Excel in dòng mới, spec đọc lại file.
- [x] 3.1.1 Web: kiểu dữ liệu và hàm tính ba dòng, test cùng bộ ca với API.
- [x] 3.1.2 Web: báo giá xe thường, báo giá bảo hiểm, Quyết toán lệnh; nhãn vi/en, test, story.
- [x] 4.1.1 QC: smoke API, E2E kèm trang hướng dẫn, xem từng ảnh.
- [x] 4.1.2 Skill `modules/cases-garage`, `modules/garage-cases`; kiểm note AFFiNE liên quan; `/sync-agents`; `/erp-local-changes-audit` hai repo.

## Verification

| Điều cần đạt | Cách kiểm |
| :--- | :--- |
| Không còn số âm | Spec, test: tổng 2.484.000, thu 2.505.600 ra 0 và dư 21.600; mở đúng phiếu demo trên |
| Tách đúng từng bên | Smoke tạo phiếu bảo hiểm thử, thu dư khách 260.000: API trả đúng bảng ví dụ, khớp cột Còn phải thu, Thu dư ở danh sách; hủy phiếu thu thì về 0 |
| Không in số đoán | Spec, test cho sổ lệch, không có sổ, tổng đang sửa khác sổ |
| Bản in và Excel cùng số | E2E so từng ô của bản in A4 với file Excel tải về, cả ba mẫu |
| In theo dịch vụ xuất hóa đơn vẫn đúng | Test bộ dòng hóa đơn: đã thu, còn lại theo phiếu |
| Phiếu thường không đổi | So model in của toàn bộ phiếu `erp_demo` trước và sau: chỉ số âm và các dòng mới khác |
| Không vỡ trang | Ảnh A4 phiếu ngắn, phiếu dài; thêm dòng không đẩy riêng chữ ký sang trang mới |
| Không hỏng luồng cũ | `e2e:garage-cases-v2-print`, smoke `garage-case-collection-split` |

- `bunx jest src/v2/modules/cases-garage`, `bunx vitest --run src/v2/core/cases-garage src/v2/modules/cases-garage`, type-check và eslint hai repo.
- Smoke và E2E chỉ chạy trên `erp_demo` sau khi xác nhận `SELECT current_database()`, dùng tài khoản `ai-test-*`, dọn dữ liệu thử. Ảnh trong trang hướng dẫn làm mờ dữ liệu khách thật.
- Phát hành API trước, web sau. Web mới gặp API cũ thì chỉ in cột Tổng thành, không lỗi. Rollback chỉ cần chạy lại code cũ.
- Chỉ commit và push khi anh yêu cầu.

Consistency Check: đạt, trừ việc chưa có trang demo HTML như đã ghi ở đầu plan.

## Session Checkpoint (2026-12-28)

- Xong cả 7 task, chưa commit, chưa push. Plane: Story KINDU-6557 chuyển `Done` sau khi push.
- So 802 phiếu `erp_demo` trước và sau: 7 phiếu khách trả dư đổi từ số âm sang 0 kèm Thu dư; phần còn lại của model in không đổi. Web và API ra cùng ba dòng ở cả 802 phiếu.
- Phát sinh: phiếu dài in ra mất phần sau trang đầu do CSS khung app. Đã sửa ở `QUOTE_PAGE_CSS`. Lợi nhuận dự kiến dùng `PRINT_PAGE_CSS` riêng nên chưa sửa (ngoài đợt).
- Chưa đo staging, production.
