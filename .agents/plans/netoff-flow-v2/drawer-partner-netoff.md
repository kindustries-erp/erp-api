# Drawer dòng tiền: 2 cột, tab chính, thanh bước, cấn trừ theo đối tượng và theo dõi công nợ

## Context
Đợt trước (KINDU-4382) đã tách "Cấn trừ" và "Liên kết" và thêm ô tìm hóa đơn, nhưng drawer `/cashflow-management-v2` vẫn một cột dài. Anh muốn dùng bố cục như phiếu thu chi garage V2, biết theo dõi cấn trừ ở đâu, và xử lý được trường hợp thu/chi để trừ nợ **của một đối tượng** chứ không chỉ định hóa đơn.

**Anh đã chốt:** 2 cột + tab chính; cấn theo đối tượng làm cả hai cách (tự phân bổ hoặc để trên đối tượng); nợ không có hóa đơn (số dư đầu kỳ) để đợt sau.

Track T1 · `erp-api`, `erp-web` · `erp-master` · không migration · Structure: `/erp-api-structure` + `/erp-ui-structure` + `/standardize-drawer` · tiền lệ KINDU-4343 (cấn trừ), KINDU-4382 (drawer), tạo mới có liên kết.

## Hiện trạng theo dõi công nợ (trả lời câu 2)

| Muốn xem | Xem ở đâu hôm nay | Thiếu |
| :-- | :-- | :-- |
| Một dòng tiền đã cấn gì | Drawer, mục Cấn trừ | Không thấy lịch sử đã gỡ/đổi |
| Dòng nào còn chưa cấn | Không có | Danh sách chỉ có "đã/chưa gắn hóa đơn" |
| Một hóa đơn còn nợ bao nhiêu | Tổng tiền − đã cấn − bù điều chỉnh | |
| Một đối tượng còn nợ bao nhiêu | `/invoice-debts`: tổng, đã trả, còn nợ, tuổi nợ, **chưa phân bổ**, còn lại sau phân bổ | Drawer không hiện |
| Sổ kế toán | Phần cấn và phần chưa phân bổ có đối tượng vào 131/331 | |

## Cấn theo đối tượng (trả lời câu 3)
Không cần loại chứng từ mới. Chỉ cần gắn **đối tượng** cho dòng tiền, sau đó chọn một trong hai:

1. **Để trên đối tượng:** không gắn hóa đơn. Số tiền thành "chưa phân bổ" của đối tượng, trừ vào công nợ tổng (`/invoice-debts`), cấn vào hóa đơn lúc nào cũng được.
2. **Phân bổ tự động:** rải vào hóa đơn còn nợ từ cũ nhất, sửa được từng dòng trước khi xác nhận, ghi qua lõi cấn trừ hiện có. Phần dư là tiền trả trước, vẫn nằm trên đối tượng.

Ví dụ: thu 12tr của Cty A đang nợ HĐ1 5tr, HĐ2 10tr. Tự phân bổ: HĐ1 5tr, HĐ2 7tr. Thu 20tr: trả hết, dư 5tr trả trước.

Số đo trên `erp_demo`: dòng **có** đối tượng gần như đã cấn hết; dòng chưa cấn còn khoảng 19 tỷ (thu) và 21 tỷ (chi) hầu hết **chưa gắn đối tượng**, nên bước chọn đối tượng là điều kiện cần (trong đó có cả khoản không phải công nợ như vay, chuyển nội bộ).

Quy tắc: tiền thu cấn HĐ bán, tiền chi cấn HĐ mua. Khớp đối tượng theo MST, không có MST thì theo tên, giống cách gom của trang công nợ (`buildInvoicePartnerSqlParts`). Đề xuất lấy hóa đơn mọi chi nhánh, như gợi ý cấn trừ hiện nay.

## Bố cục drawer (câu 1)

```
Giao dịch FT123        (1)✓ Thông tin (2)✓ Đối tượng (3)◔ Cấn trừ (4)○ Liên kết
[Cấn trừ & công nợ] [Liên kết] [Lịch sử]
┌ Cột trái (cố định) ─┬ Cột phải (theo tab) ──────────────────────────┐
│ Thông tin giao dịch │ Đối tượng: Cty A                              │
│ Đối tượng           │ Còn nợ 30tr · Chưa phân bổ 2tr · HĐ mở 4      │
│ Phân loại, mục đích │ [Phân bổ tự động] [Để trên đối tượng]         │
│ Ghi chú, chi nhánh  │ Phiếu nháp → Đã cấn → Tìm hóa đơn             │
└─────────────────────┴───────────────────────────────────────────────┘
```

- `V2StandardDrawer` `TWO_COLUMNS`, cỡ `LG`: cột trái là `children`, mỗi tab chính có `rightPanel`. Mobile một cột do drawer chuẩn xử lý.
- Thanh bước: `V2SectionNav` (biến thể header, như `GarageCashflowDrawer.nav.hook.ts`). Vì nội dung nằm ở hai cột và nhiều tab, thêm prop tùy chọn `activeKey`/`onSelect` để bấm bước thì chuyển tab; không đổi hành vi nơi đang dùng.
- Trạng thái bước: Thông tin luôn đủ; Đối tượng đủ khi có đối tượng; Cấn trừ trống / một phần / đủ theo số còn phải cấn; Liên kết theo số liên kết.

## Thiết kế

**API** (`netoff-flow-finance`, quyền `READ` nguồn + `INVOICES:READ`, không đổi đường ghi)
- `GET sources/:id/partner`: đối tượng của dòng, tổng còn nợ, số HĐ mở, tiền chưa phân bổ (tái dùng `buildUnallocatedByTaxSql`), danh sách HĐ mở cũ trước, kèm đề xuất phân bổ.
- Engine thuần `allocateOldestFirst(remaining, invoices)` trong `v2/core/netoff-flow-core/engines`.
- `GET sources/:id/history`: mọi phân bổ kể cả đã đảo, người làm, thời điểm, lô đối chiếu.
- Xác nhận phân bổ: dùng `POST preview` và `POST allocations` sẵn có (một lệnh, nhiều dòng).

**API** (`cashflow-vouchers-management`)
- Đổi đối tượng của dòng thì sau commit làm mới bút toán (131/331); hiện chỉ mirror, không hạch toán lại. Cùng quy tắc với cấn trừ: có thể đè bút toán sửa tay của dòng đó.
- Danh sách: thêm trạng thái cấn (Chưa / Một phần / Đủ), số còn chưa cấn, lọc và sắp phía server.

**Web**
- Lõi `core/netoff`: thẻ đối tượng (`NetoffPartnerSummary`), nút phân bổ tự động đổ vào `NetoffDraftList` sẵn có, danh sách lịch sử.
- Chọn đối tượng ngay trong tab cấn trừ bằng `CashflowPartnerAutocomplete`, lưu qua API sửa nhãn hiện có (cần `UPDATE` nguồn). Đối tượng chỉ có trên hóa đơn thì tạo trước, như form hiện nay.
- "Để trên đối tượng": lưu đối tượng, hiện câu xác nhận số tiền chưa phân bổ và link sang `/invoice-debts`.
- Đối tượng của dòng khác đối tượng của hóa đơn đã cấn: hiện cảnh báo, không chặn.
- Bảng: cột "Cấn trừ" và bộ lọc.

## Task Breakdown
**Ngay sau OK:** tạo Story + Task trên Plane (KINDU, module `cashflow-vouchers`) trước khi sửa file.

| Task | Nội dung | Kiểm |
| :-- | :-- | :-- |
| 1.1.1 | Engine `allocateOldestFirst` + spec (đủ, thiếu, dư, số lẻ) | jest |
| 1.1.2 | SQL HĐ mở theo đối tượng + `sources/:id/partner` + spec (403) | jest |
| 1.1.3 | `sources/:id/history` + spec | jest |
| 1.2.1 | Làm mới bút toán khi đổi đối tượng (cả đường áp file đối chiếu) + spec | jest |
| 1.2.2 | Danh sách: trạng thái cấn, số chưa cấn, lọc, sắp + spec | jest |
| 2.1.1 | `V2SectionNav` thêm `activeKey`/`onSelect` + test | vitest |
| 2.1.2 | `core/netoff`: thẻ đối tượng, phân bổ tự động, lịch sử + story, test | vitest |
| 2.2.1 | API client, query của module | tsc |
| 2.2.2 | Drawer 2 cột + tab chính + thanh bước (tách file, mỗi file < 180 dòng) | vitest |
| 2.2.3 | Tab cấn trừ: chọn đối tượng, hai nút, cảnh báo lệch đối tượng | vitest |
| 2.2.4 | Cột và bộ lọc "Cấn trừ" ở bảng | vitest |
| 3.1.1 | `tsc`, jest, `scan-oversized-files.ts --strict`, `check:ci`, vitest | xanh |
| 3.1.2 | E2E `ai-test-*` trên `erp_demo` (in `current_database()` trước): tự phân bổ 2 HĐ, dư thành trả trước, để trên đối tượng, gỡ, lịch sử; desktop và 390×844; dọn dữ liệu thử | ALL PASS |
| 3.1.3 | Module skill, `/sync-agents`, `/erp-local-changes-audit`, commit (API trước), chỉ push khi anh bảo | |

## Verification
Cổng 3.1.1 xanh; E2E qua cả hai khổ; sau "Phân bổ tự động", `/invoice-debts` của đối tượng giảm đúng số đã cấn và phần dư hiện ở "chưa phân bổ"; bút toán của dòng ghi 131/331 cho phần dư (môi trường bật `ENABLE_LIVE_AUTO_POSTING`, nếu tắt thì ghi rõ là chưa kiểm được).

## Ngoài phạm vi
- Số dư công nợ đầu kỳ và nợ không có hóa đơn (cần bảng mới).
- Phân bổ hàng loạt nhiều dòng tiền một lần; hoàn tiền ngược chiều.
- Tự gợi ý đối tượng và Phân loại cho sao kê mới (nên làm kế tiếp vì phần lớn dòng chưa có đối tượng).
- Đưa trang công nợ V2 (`v2/modules/invoice-debts`) lên thay V1.
