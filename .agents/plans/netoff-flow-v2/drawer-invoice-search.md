# Drawer dòng tiền: làm rõ "cấn trừ" và "liên kết", tìm hóa đơn bằng ô tìm kiếm

## Context
Drawer `/cashflow-management-v2` có hai mục dễ nhầm: "Cấn trừ" (trừ công nợ thật) và "Hóa đơn liên kết" (chỉ tra cứu, nhưng đang liệt kê cả dòng cấn trừ với badge riêng). Phần gợi ý của mục liên kết bắt mở modal mới chọn được hóa đơn khác.

**Anh đã chốt:** giữ hai khái niệm, làm UX rõ hơn, thêm icon chấm than kèm tooltip giải thích; ô tìm kiếm cho cả hai mục; người không có quyền xem hóa đơn vẫn xem được danh sách đã gắn.

Track T1 · `erp-api`, `erp-web` · `erp-master` · không migration · chuẩn `/erp-api-structure`, `/erp-ui-structure` · tiền lệ KINDU-4343 (cấn trừ), KINDU-4043 (liên kết).

## Cấn trừ, liên kết và phân loại khác nhau thế nào (hiện trạng đã đọc từ code)

| | Cấn trừ | Liên kết | Phân loại / Mục đích |
| :-- | :-- | :-- | :-- |
| Trả lời câu hỏi | Tiền này trả cho hóa đơn nào, bao nhiêu | Dòng tiền này liên quan tới hóa đơn nào | Dòng tiền này là loại thu chi gì |
| Dùng để | Theo dõi công nợ | Tra cứu, đối chiếu chứng từ | Báo cáo dòng tiền, lọc, xuất Excel |
| Đụng công nợ, bút toán | Có | Không | Không |
| Ràng buộc | Có số tiền, đúng chiều, không vượt dư | Không có số tiền | Mục đích phải thuộc đúng Phân loại |

Ví dụ nên dùng liên kết (em suy từ thiết kế, anh xác nhận giúp): hóa đơn đã tất toán bằng chứng từ khác, hoặc mới chỉ muốn đánh dấu chứng từ liên quan mà chưa trừ nợ.

**Đã có trường phân loại chưa:** có. `cashflow_classification` (4 giá trị: Hoạt động kinh doanh, Đầu tư, Tài chính, Khác) và `cashflow_purpose` (19 mục đích, mỗi mục thuộc một số phân loại), định nghĩa tại `erp-web/src/v2/core/cashflow-vouchers/domain/value-objects/cashflowAttributes.ts`. Cột `category_id` có trong bảng nhưng chưa dòng nào điền.

**Tiêu chí đang dùng:**
- Nhập tay: kế toán chọn trong drawer, form nhập hoặc file đối chiếu. Server chỉ kiểm cặp Phân loại và Mục đích.
- Nhập sao kê: không tự phân loại.
- Script chạy tay theo kỳ (`classify-bank-period.ts`): (1) khớp từ khóa trong đối tác và diễn giải (`cashflow-rule-classifier.ts`, có cả danh sách tên cá nhân ghi cứng cho khoản vay); (2) không khớp thì dựa vào hóa đơn đã cấn: toàn HĐ ra và tiền vào là "Khách hàng thanh toán", toàn HĐ vào và tiền ra là "Thanh toán NCC"; (3) còn lại ghi "check lại".

**Độ phủ trên `erp_demo`:** sao kê 1.343/2.006 dòng (67%), sổ quỹ 179/179. Theo quý 2026: Q1 đến Q3 khoảng 97–98%, Q4 chỉ 16/305; năm 2025 chưa có.

## Thiết kế

### 1. Tách rõ hai mục
| | Cấn trừ công nợ | Liên kết tra cứu |
| :-- | :-- | :-- |
| Tiêu đề | "Cấn trừ công nợ hóa đơn" | "Liên kết tra cứu (không trừ nợ)" |
| Danh sách | Như hiện tại | Chỉ dòng `LINK` |
| Tooltip | Công nợ hóa đơn giảm thật, bút toán được làm mới; muốn hủy thì đảo cấn trừ, lịch sử vẫn giữ | Chỉ ghi nhận hóa đơn liên quan; không trừ công nợ, không sinh bút toán; gỡ được |

- Icon: dùng sẵn `V2InfoHint` (`shared/components/molecules/v2-info-hint`: desktop hover, mobile chạm hiện popover), đặt ở `titleExtra` của `DrawerSection`. Không dùng `AppTooltip` trực tiếp vì nó tắt trên mobile.
- Mục nhãn (Phân loại / Mục đích) cũng có `V2InfoHint`: "Dùng cho báo cáo dòng tiền, không ảnh hưởng công nợ và bút toán".
- Mục liên kết bỏ dòng `NET_OFF`, thay bằng một câu "N hóa đơn đã cấn trừ, xem ở mục Cấn trừ". Người **không có** `INVOICES:READ` không thấy mục cấn trừ, nên với họ danh sách vẫn đủ hai loại kèm badge như hiện nay.

### 2. Ô tìm kiếm thay nút mở modal
- Ô trống: hiện gợi ý như cũ. Gõ: tìm trên server, debounce 300ms. Bỏ nút và `V2InvoiceSelectionModal` khỏi drawer này (component vẫn dùng ở nơi khác).
- Trường tìm (theo trang danh sách hóa đơn, `invoice-list-query.service.ts:442`): số HĐ, ký hiệu, tên đối tác, MST, diễn giải, số tiền (tổng, trước thuế, thuế; mục cấn trừ thêm số còn phải cấn). Số tiền chỉ so khi từ khóa là số từ 3 chữ số, bỏ dấu `.` `,`.
- Placeholder (vi/en): "Số HĐ, ký hiệu, đối tác, MST, diễn giải, số tiền".
- Phạm vi: mục cấn trừ giữ đúng chiều và còn dư; mục liên kết tìm cả HĐ ra và vào như modal cũ (đúng chiều xếp trước), bỏ HĐ đã gắn hoặc đã cấn và trạng thái 4, 6. Tối đa 20 kết quả.
- Mỗi kết quả hiện số HĐ, ngày, đối tác, số tiền.
- Dùng `V2SearchInput` cho cả hai mục; thêm prop tùy chọn `inputClassName` để trên mobile cao 44px, chữ 16px.

### 3. RBAC
| Thao tác | API | Web |
| :-- | :-- | :-- |
| Tìm và gợi ý | `READ` BANK/CASH theo nguồn thật + `INVOICES:READ` (facade đã kiểm, thêm test cho `search`) | Hiện khi có `UPDATE` nguồn **và** `INVOICES:READ` |
| Gắn, gỡ liên kết | `UPDATE` + `INVOICES:READ` | Ẩn nút khi thiếu quyền |
| Xem danh sách đã gắn | Không đổi | Vẫn xem được |

Sửa luôn lỗi hiện tại: mục liên kết gọi gợi ý chỉ theo `canUpdate`, người thiếu `INVOICES:READ` sẽ gặp 403. Phạm vi chi nhánh của hóa đơn giữ như hiện nay.

## Task Breakdown
**Ngay sau OK, trước khi sửa file:** tạo Story + Task trên Plane (KINDU, module `cashflow-vouchers`).

**API**
- 1.1.1 `v2/core/invoices-core/helpers/invoice-search.sql.ts` + spec: điều kiện tìm dùng chung (tham số hóa, escape `%_`).
- 1.1.2 Cấn trừ: `NETOFF_CANDIDATES_SQL` (`netoff-flow.sql.ts`) và `netoff-flow-query.service.ts` dùng điều kiện mới + spec.
- 1.1.3 Liên kết: DTO thêm `search`, controller, `cashflow-links-flow-finance.facade.ts`, `cashflow-link-suggestion.service.ts`, SQL tìm; trả thêm `partnerName`, `direction` + spec (gồm 403 khi thiếu `INVOICES:READ`).

**Web**
- 2.1.1 `V2SearchInput` thêm `inputClassName` + test.
- 2.1.2 `core/netoff` `NetoffCandidateList` dùng `V2SearchInput`, placeholder mới, story, test.
- 2.1.3 `core/cashflow-vouchers` `CashflowInvoiceSuggestions`: ô tìm, đối tác, trạng thái không tìm thấy, story, test.
- 2.2.1 API client và query của module nhận `search`.
- 2.2.2 `CashflowManagementDrawer.invoices.tsx`: tìm kiếm, bỏ modal, lọc `LINK`, quyền + test.
- 2.2.3 `CashflowManagementDrawer.tsx`: tiêu đề, `V2InfoHint`, số đếm, locale vi/en + test.

**QC**
- 3.1.1 `tsc`, jest phạm vi chạm, `scan-oversized-files.ts --strict`, web `check:ci`, vitest, grep audit UI.
- 3.1.2 E2E `ai-test-*` trên `erp_demo` (in `SELECT current_database();` trước): tìm theo số HĐ và số tiền ở cả hai mục, gắn, gỡ, cấn, mở tooltip; desktop và 390×844; dọn dữ liệu thử.
- 3.1.3 Module skill, `/sync-agents`, `/erp-local-changes-audit`, commit (API trước). Chỉ push khi anh bảo.

## Ngoài phạm vi đợt này
Tự gợi ý Phân loại / Mục đích cho sao kê mới (đưa bộ quy tắc từ script lên API, gợi ý khi nhập sao kê và trong drawer, kế toán xác nhận). Đây là chỗ đang thiếu nhiều nhất (Q4/2026); em đề xuất làm thành đợt riêng, anh muốn gộp vào đợt này thì báo.

## Verification
Các cổng 3.1.1 xanh; E2E 3.1.2 pass trên cả hai khổ; gõ "1.500.000" ra đúng hóa đơn có số tiền đó; tài khoản thiếu `INVOICES:READ` thấy danh sách đã gắn, không thấy ô tìm và không gặp lỗi 403.
