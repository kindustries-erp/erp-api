# Plan: Zalo chăm sóc khách garage (v2, sau review nghiệp vụ)

- **Trạng thái:** anh đã duyệt (OK ngày 2026-12-05). Đang làm Task 1.1.1.
- **Plane:** project KINDU, module `customer-care-garage`, story `KINDU-3264` (DB), `KINDU-3265` (API), `KINDU-3266` (QC), task `KINDU-3267`–`KINDU-3293` (xem mục 9, 12).
- **Cách làm:** module mới theo v2, sinh bằng plop, theo `/erp-api-structure` Phần B.
- **Tenant:** greenway trước.
- **Ngày cập nhật:** 2026-12-05.
- **Thay đổi so với v1:** token Zalo chỉ nằm trong file env, không lưu DB (D10); sửa theo 3 review nghiệp vụ độc lập (vận hành và CSKH; chính sách Zalo, chi phí, pháp lý; dữ liệu và business rule) và theo các quyết định của anh ở mục 2.

## 1. Mục tiêu

- **Tin cảm ơn kèm đánh giá:** tự gửi tin Zalo cho khách **3 ngày sau khi giao xe**. Khách chấm sao, kết quả lưu về ERP. Đánh giá từ 3 sao trở xuống được báo ngay cho quản lý.
- **Tin sinh nhật:** đúng ngày sinh nhật (hoặc trước N ngày, cài đặt được), gửi tin chúc mừng kèm **mã voucher riêng** cho khách garage.
- **Tôn trọng quyền từ chối:** khách rút đồng ý trên Zalo, hoặc nhân viên đánh dấu khách không nhận tin, thì hệ thống ngừng gửi.

## 2. Quyết định đã chốt

| # | Mục | Chốt | Nguồn |
|---|---|---|---|
| D1 | Mốc tính ngày gửi | **Có phiếu tiếp nhận đã giao xe** (status `DELIVERED`, chưa xóa, gắn RO qua `case_id`) **thì lấy `vehicle_receptions_garage.delivered_at`**. Không có thì lấy `cases_garage.delivered_at` (KGara chiếu từ `ngayGiaoXeFull`), sau đó đến `completed_at`. Tin lưu lại nguồn mốc ở `anchor_source` | Anh, review DL |
| D2 | Phiếu đổi trạng thái sau khi đã xếp tin | Đồng ý. Lúc gửi phải kiểm lại điều kiện; sai thì không gửi (`CANCELLED_STALE`) | Anh |
| D3 | SĐT nhận tin | **Chỉ dùng SĐT của khách garage** (`garage_customers.phone`, qua `customer_id`), tức SĐT nhân viên nhập khi làm phiếu tiếp nhận hoặc phiếu dịch vụ. **Không lấy SĐT từ dữ liệu KGara.** Phiếu chưa gắn khách garage thì không gửi (`SKIPPED_NO_CUSTOMER`) | Anh |
| D4 | Đánh giá thấp | Đánh giá **1, 2 hoặc 3 sao** (hoặc có lời bình) thì **gửi thông báo cho quản lý** qua hộp thông báo ERP (`notifications-inbox`) | Anh |
| D5 | Rút đồng ý / không nhận tin | **Dùng cờ.** Webhook `user_withdraw` của Zalo, hoặc nhân viên bật trên ERP, thì đánh cờ không nhận tin. Mọi chiến dịch, mọi kênh bỏ qua khách có cờ | Anh |
| D6 | Kênh gửi | **Chỉ ZBS Template Message theo SĐT**, gửi tự động. Không làm Tin Tư vấn, ZBS theo user_id, ghép user Zalo với khách hay form xin thông tin khi khách quan tâm OA (xem mục 13, để sau). Khách trả lời tin thì quản lý xử lý trên OA Manager | Anh, 2026-12-05 |
| D7 | Phiếu loại trừ | Danh mục `INTERNAL`, `OJ`; phiếu chưa có danh mục thì xét `classification` là `OJ`/`OJ_NGOAI`; tài khoản KGara `OJ`. Thêm phiếu có `exclude_from_reports = true` | Đã chốt, bổ sung từ review |
| D8 | Sinh nhật | Chỉ gửi khách garage, không gửi khách tiềm năng. Dùng template Voucher có ảnh, ERP sinh mã cho từng khách | Đã chốt trước |
| D9 | Form khi khách quan tâm OA | Để sau (mục 13). Khi làm: gửi 1 lần, không hứa ưu đãi | Anh, 2026-12-05 |
| D10 | Token Zalo | **Chỉ dùng file env, không lưu token trong DB.** Env chứa `ZALO_ACCESS_TOKEN` và `ZALO_REFRESH_TOKEN` (lấy từ API Explorer). App giữ token trong RAM và tự refresh khi đang chạy. **Hệ quả đã chấp nhận:** refresh token dùng 1 lần, nên sau lần refresh đầu thì token trong env hết hiệu lực; mỗi lần restart hoặc deploy, app báo token hỏng và **dừng gửi** cho tới khi anh lấy cặp token mới, sửa env hoặc secret rồi deploy lại. API phải chạy **đúng 1 bản** (nhiều bản sẽ refresh đè và hủy token của nhau). Chi tiết mục 7.1 | Anh, 2026-12-05 |
| D11 | Ngày gửi | Mặc định **N = 3** ngày, đổi được trong cài đặt (D13). Review xác nhận gửi ngày 2 **không rẻ hơn**: khung 48h miễn phí tính từ lúc khách nhắn OA, không tính từ ngày giao xe. Không gửi Chủ nhật, dời sang thứ Hai | Review |
| D12 | Template cảm ơn | ID **678505** (đang duyệt), Tag 2. Không thêm lời mời quan tâm OA hay ưu đãi vào template, để không bị chuyển sang Tag 3 | Review PL |
| D13 | Bật/tắt và số ngày | Mỗi chiến dịch có **công tắc bật/tắt riêng** trên màn hình cài đặt: **Tin cảm ơn** gồm bật/tắt + **số ngày sau giao xe** (mặc định 3); **Tin sinh nhật** gồm bật/tắt (+ số ngày gửi trước sinh nhật, mặc định 0 = đúng ngày). Chi tiết mục 4.0 | Anh, 2026-12-05 |
| D14 | Chống gửi quá nhiều | Giới hạn tổng **2 tin/SĐT/30 ngày** cho mọi chiến dịch (cài đặt được); không tự gửi lại khi không chắc Zalo đã nhận; gửi thử chỉ tới SĐT cho phép; đánh `SENDING` trước khi gọi Zalo. Chi tiết mục 4.8 | Anh, 2026-12-05 |
| D15 | Đồng ý nhận tin | **Chưa ghi nhận đồng ý** (không thêm cột, không thêm ô trên phiếu). Khách không muốn nhận thì **chặn OA** hoặc rút đồng ý trên Zalo; ERP nhận tín hiệu (-139/-141 khi gửi, webhook `user_withdraw`) và bật cờ không nhận tin; nhân viên cũng bật cờ tay được. **Rủi ro đã chấp nhận:** review pháp lý khuyến nghị có đồng ý cho tin ưu đãi (sinh nhật, voucher); nên xem lại trước khi bật GĐ2 | Anh, 2026-12-05 |
| D16 | Phiếu bảo hành / làm lại | **GĐ1 chưa làm:** chưa có field nhận biết nên xử lý như phiếu thường. Sau này phiếu bảo hành sẽ là **một chiến dịch riêng** (ví dụ tin kích hoạt bảo hành), xem mục 13 | Anh, 2026-12-05 |

### 2.2 Việc còn chờ anh quyết

| # | Câu hỏi | Em đề xuất |
|---|---|---|
| Q1 | Chia 2 giai đoạn (mục 3)? | Đồng ý chia: giai đoạn 1 là tin cảm ơn, giai đoạn 2 là sinh nhật và voucher |
| Q2 | Ai nhận thông báo đánh giá thấp? | Danh sách user cấu hình trong settings (`low_rating_notify_user_ids`), mặc định là quản lý xưởng. Hạn gọi lại khách 24h |
| Q3 | Xe bảo hiểm và xe công ty có gửi không? | Vẫn gửi, vì theo D3 SĐT là của khách garage do nhân viên nhập. Nhân viên có thể bật cờ không nhận tin cho từng khách |
| Q4 | Khách còn xe đang làm? | Khách đang có phiếu mở (xe còn trong xưởng) thì hoãn tin cảm ơn. Phiếu bảo hành và làm lại: GĐ1 chưa phân biệt, xử lý như phiếu thường (D16) |
| Q5 | Tài khoản ZBS "Blueway Automotives" của pháp nhân nào? | Phải đúng pháp nhân chủ OA, hoặc có giấy ủy quyền, **trước khi nạp tiền** |
| Q6 | Voucher sinh nhật: giá trị, điều kiện, hạn dùng | Giá trị cố định, hạn 30 ngày kể từ ngày gửi, không cộng gộp, chỉ dùng cho khách đó. Đổi mã phải gắn RO |

## 3. Phạm vi theo giai đoạn

| Giai đoạn | Nội dung | Lý do |
|---|---|---|
| **GĐ1** | Tin cảm ơn kèm đánh giá qua ZBS theo SĐT; lưu đánh giá; báo quản lý khi đánh giá ≤ 3 sao; cờ không nhận tin và webhook `user_withdraw`; webhook nhận tin và đánh giá; settings; nhật ký tin; báo cáo tháng đơn giản | Có dữ liệu ngay (khách có SĐT từ phiếu); chi phí thấp; ít rủi ro chính sách |
| **GĐ2** | Sinh nhật và voucher, gửi bằng ZBS theo SĐT | Staging có 0 khách có ngày sinh; quota Tag 3 đang bằng 0; cần trang chương trình khách hàng thân thiết công khai trước khi tạo template |

Thiết kế DB và module vẫn tính đủ cho GĐ2 (cột, enum chiến dịch) để GĐ2 không phải đổi cấu trúc lớn.

## 4. Luồng và quy tắc

```mermaid
flowchart LR
  J1[Job 08:00 xếp tin cảm ơn] --> Q[(customer_care_messages_garage)]
  J2[GĐ2: Job 08:05 xếp tin sinh nhật, sinh mã] --> Q
  J3[Job 10 phút/lần, trong khung giờ cài đặt] --> CHK{Kiểm lại điều kiện}
  CHK -->|sai| X[CANCELLED_STALE]
  CHK -->|đúng| ZP[ZBS theo SĐT]
  W[Webhook user_feedback] --> FB[(customer_care_feedbacks_garage)] -->|≤ 3 sao| N[Thông báo quản lý]
  WD[Webhook user_withdraw / nhân viên bật cờ] --> OPT[Cờ không nhận tin]
```

### 4.0 Cài đặt chiến dịch (D13)

| Chiến dịch | Công tắc | Số ngày | Cài đặt khác |
|---|---|---|---|
| Tin cảm ơn (`THANKS_AFTER_SERVICE`) | `enabled`, mặc định **tắt** | `delay_days`: gửi sau bao nhiêu ngày kể từ ngày giao xe, **1–30**, mặc định **3** | Khung giờ gửi, bỏ qua Chủ nhật, template, ngưỡng sao báo quản lý, người nhận thông báo |
| Tin sinh nhật (`BIRTHDAY`, GĐ2) | `enabled`, mặc định **tắt** | `days_before`: gửi trước sinh nhật bao nhiêu ngày, **0–7**, mặc định **0** (đúng ngày) | Khung giờ gửi, template, giá trị và hạn dùng voucher |

Quy tắc khi đổi cài đặt:
- **Tắt** chiến dịch: job không xếp tin mới; các tin `PENDING` chưa gửi của chiến dịch đó chuyển `CANCELLED_DISABLED`. Tin đã gửi giữ nguyên.
- **Bật lại**: `active_from` = thời điểm bật, nên không gửi bù cho các phiếu giao xe hoặc sinh nhật trong lúc tắt (mục 4.1).
- **Đổi số ngày**: chỉ áp cho tin xếp sau thời điểm đổi; tin đã xếp giữ lịch cũ, không xếp lại.
- Validate số ngày ngoài khoảng cho phép thì trả 400. Mọi thay đổi ghi audit (ai đổi, giá trị trước và sau).
- Không cho bật nếu chưa có `template_id` hoặc kết nối Zalo đang lỗi (trả 400 kèm lý do).

### 4.1 Chọn phiếu gửi tin cảm ơn
- Phiếu `COMPLETED`, chưa xóa (`is_deleted = false`, `external_deleted_at IS NULL`), không thuộc nhóm loại trừ (D7).
- Phiếu có `customer_id` và khách garage có SĐT di động hợp lệ (D3).
- Mốc giao xe lấy theo D1, quy về ngày giờ Việt Nam.
- Ngày gửi dự kiến = mốc + N. Job quét các phiếu có mốc trong khoảng [hôm nay − N − 2, hôm nay − N] để bù các lần job bị lỡ. **Quá N + 2 ngày thì không gửi nữa.**
- Mốc phải không sớm hơn `active_from`. Lúc bật chiến dịch, `active_from` mặc định là thời điểm bật, không cho lùi về quá N + 2 ngày, để không gửi cho hàng trăm phiếu cũ.
- Bỏ qua khi:
  - Khách có cờ không nhận tin (D5).
  - Khách đang có phiếu khác chưa hoàn thành (hoãn, theo Q4).
- Chống trùng:
  - Mỗi phiếu 1 tin (`dedupe_key = THANKS:<case_id>`). Phiếu mở lại rồi hoàn thành lần nữa không gửi lại; sửa mốc giao xe không xếp lại.
  - Mỗi SĐT tối đa 1 tin trong 7 ngày. Khách 2 xe xong cùng đợt thì gửi 1 tin cho phiếu giao sau cùng; các phiếu còn lại ghi `SKIPPED_DEDUPE`, trỏ về tin đã gửi.
  - Giới hạn tổng theo SĐT cho mọi chiến dịch (mục 4.8).

### 4.2 Kiểm lại lúc gửi (D2)
Lúc lấy tin ra gửi (`FOR UPDATE SKIP LOCKED`), kiểm lại:
- phiếu vẫn `COMPLETED`, chưa xóa, chưa bị KGara xóa, chưa chuyển sang nhóm loại trừ;
- khách chưa bật cờ không nhận tin;
- SĐT của khách vẫn hợp lệ. Nếu khách đã đổi SĐT thì gửi tới SĐT mới và ghi lại.

Sai bất kỳ điều kiện nào thì đánh `CANCELLED_STALE` kèm lý do.

### 4.3 SĐT
- Chuẩn hóa về dạng `84` + 9 số (dùng lại `normalizeVnPhone`).
- Thêm helper `isVnMobile`: chỉ nhận đầu số di động (3, 5, 7, 8, 9 sau `84`). Số bàn hoặc số không hợp lệ thì ghi `SKIPPED_INVALID_PHONE`.

### 4.4 Đánh giá và báo quản lý (D4)
- Đánh giá đến từ webhook `user_feedback` (template rating, ghép qua `tracking_id`). Mỗi tin 1 đánh giá, ghi idempotent.
- Đánh giá ≤ 3 sao, hoặc có lời bình: tạo thông báo trong `notifications-inbox` cho danh sách người nhận (Q2). Nội dung gồm tên khách, SĐT, biển số, số RO, số sao, lời bình, có link mở phiếu.
- Đánh giá có trạng thái xử lý `NEW → CONTACTED → RESOLVED`, người xử lý, ghi chú, hạn 24h (đối chiếu trên báo cáo).

### 4.5 Cờ không nhận tin (D5)
- Lưu ở **cấp SĐT** (bảng `customer_care_opt_outs_garage`: `phone`, `zalo_user_id`, lý do, nguồn, thời điểm, người bật). Mỗi khách có thể có nhiều nguồn, kể cả số chưa có hồ sơ khách.
- Nguồn bật cờ:
  - Webhook `user_withdraw`.
  - Mã lỗi -139/-141 (khách chặn OA hoặc từ chối nhận).
  - Nhân viên bật trên ERP.
- **Giới hạn khi chỉ dùng ZBS theo SĐT:** webhook `user_withdraw` chỉ có user_id, không có SĐT. ERP lưu cờ theo `zalo_user_id`, rồi gọi API chi tiết người dùng lấy `shared_info.phone` (chỉ có nếu khách từng chia sẻ). Lấy được SĐT thì chặn theo SĐT. Không lấy được thì báo quản lý để tìm khách và bật cờ tay.
- Khi nhận `user_withdraw`: bật cờ, hủy các tin đang chờ của SĐT đó (nếu biết SĐT), ghi audit. ERP không lưu dữ liệu Zalo nào khác của user.
- Nhân viên được bật hoặc tắt cờ (có audit). Tắt cờ nguồn `user_withdraw` thì phải ghi lý do.

### 4.6 Mã lỗi Zalo

| Mã lỗi | Ý nghĩa | Xử lý |
|---|---|---|
| -133, -144, -147 | Ngoài giờ cho phép / hết quota ngày | Hẹn gửi lại 8h hôm sau |
| -115 | **Hết số dư ZBS** | Dừng lô, báo admin nạp tiền |
| -1351 | **OA bị chặn do vi phạm** | Dừng toàn bộ chiến dịch, báo admin |
| -124, -120, -135, -136, -131 | Lỗi token, quyền, cấu hình, template chưa duyệt | Dừng lô, báo admin |
| -137 | Thanh toán thất bại | Dừng lô, báo admin |
| -1441, -1471, -1472 | Vượt hạn mức hậu mãi Tag 3 (GĐ2) | -1441: dừng chiến dịch sinh nhật đến tháng sau; -1471/-1472: hoãn |
| -108, -118 | SĐT sai / không dùng Zalo | `FAILED` |
| -139, -141 | Khách từ chối nhận / chặn OA | `FAILED` và bật cờ không nhận tin |
| Lỗi kết nối trước khi gửi (không kết nối được, DNS, 5xx có mã từ chối rõ) | – | Thử lại tối đa 3 lần, cách 30 phút |
| Timeout hoặc không rõ Zalo đã nhận chưa | – | `UNKNOWN`, **không tự gửi lại**; chờ webhook `user_received_message` (có thì `DELIVERED`), sau 24h vẫn không có thì báo admin |

### 4.7 GĐ2: Sinh nhật và voucher
- Ngày gửi = ngày sinh nhật năm nay − `days_before` (mục 4.0); trùng ngày và tháng (giờ VN). Người sinh 29/02 nhận vào 28/02 năm không nhuận. `dedupe_key = BIRTHDAY:<customer_id>:<yyyy>`.
- Gọi API quota trước khi xếp tin. Nếu `monthlyPromotionQuota` bằng 0 thì không xếp và báo admin.
- Nguồn ngày sinh: lưu thêm `birth_date_source` (`MANUAL`; nguồn Zalo để sau, mục 13). Ngày sinh nhập tay luôn được ưu tiên. Năm sinh vô lý (dưới 16 tuổi hoặc ở tương lai) thì bỏ.
- Voucher:
  - Mã ngẫu nhiên, không đoán được, UNIQUE.
  - Hạn dùng và giá trị theo Q6.
  - Tin gửi lỗi (-108/-118) thì hủy mã.
  - Đổi mã khóa `pessimistic_write`, bắt buộc gắn `case_id`, ghi người áp mã và số tiền giảm. Chỉ đổi 1 lần.
  - RO bị hủy thì trả mã về trạng thái còn dùng được, nếu mã còn hạn.
- Cách tin cảm ơn dưới 7 ngày (cùng SĐT) thì ưu tiên tin sinh nhật; tin cảm ơn ghi `SKIPPED_FREQUENCY`.

### 4.8 Chống gửi quá nhiều (D14)

| # | Chốt chặn | Cách làm |
|---|---|---|
| A | Giới hạn tổng theo SĐT | `max_per_phone_30d` (mặc định 2) áp cho **mọi chiến dịch**. Lúc xếp tin và lúc gửi đều đếm tin `SENDING`/`SENT`/`DELIVERED`/`UNKNOWN` của SĐT trong 30 ngày; đủ thì `SKIPPED_FREQUENCY` |
| B | Không gửi trùng khi lỗi mơ hồ | Chỉ thử lại khi chắc chắn chưa gửi; timeout thì `UNKNOWN`, không gửi lại (bảng 4.6) |
| C | Gửi thử (`test-send`) | Chỉ tới SĐT trong `ZALO_DEV_ALLOWED_PHONES` hoặc SĐT admin nhập và thuộc danh sách đó; tối đa 5 lần/giờ/người; tin gửi thử ghi `campaign = TEST`, không tính vào giới hạn A |
| D | Hai luồng cùng gửi một tin | Lấy tin bằng `FOR UPDATE SKIP LOCKED`, đổi sang `SENDING` và commit **trước** khi gọi Zalo; chỉ tin `PENDING` mới được lấy |
| E | Các chốt đã có | `dedupe_key` UNIQUE (1 tin/phiếu, 1 tin sinh nhật/năm), `dedupe_days` 7 ngày/SĐT, cửa sổ N + 2, `active_from`, cờ không nhận tin, khung giờ, bỏ qua Chủ nhật, quota của Zalo |

## 5. Chi phí ước tính mỗi tháng

| Khoản | Số tiền |
|---|---|
| Gói OA Tăng trưởng | 2,5 triệu/năm (đã có) |
| Tin cảm ơn ZBS | 200–300đ/tin × khoảng 60 tin ≈ **12–18 nghìn** |
| Tin sinh nhật (GĐ2) | 300–700đ/tin, khoảng vài chục tin, dưới 50 nghìn |

Đơn giá chưa gồm VAT và **chưa kiểm chứng chắc chắn**: trang giá ngày 05/12/2026 ghi khoảng 200đ, voucher 300đ, khác số trong plan v1. Cần xác nhận lại trên tài khoản ZBS. Dù giá nào, tổng chi phí vẫn nhỏ.

## 6. DB

**Bảng mới:** 4 bảng ở GĐ1. **Bảng có sẵn được thêm cột:** chỉ `garage_customers`, ở GĐ2. **Bảng chỉ đọc** (không sửa cấu trúc): `cases_garage`, `vehicle_receptions_garage`, `garage_customers`, `erp_module_categories`. **Không có bảng hay cột token** (D10).

Cột chung mọi bảng mới: `id` uuid PK, `extra_data` jsonb (mặc định `{}`, theo `CoreBaseEntity` v2), `created_at`, `updated_at` (timestamptz). Bảng cấu hình có thêm `created_by`, `updated_by`.

### 6.1 `customer_care_settings_garage`: cấu hình chiến dịch (GĐ1)

Mỗi dòng là một chiến dịch; seed 2 dòng ở trạng thái tắt.

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `key` | varchar(50), UNIQUE | `THANKS_AFTER_SERVICE`, `BIRTHDAY` |
| `enabled` | boolean, mặc định false | Công tắc bật/tắt (D13) |
| `delay_days` | smallint, null | Tin cảm ơn: gửi sau N ngày kể từ ngày giao xe, 1–30, mặc định 3 |
| `days_before` | smallint, null | Sinh nhật: gửi trước N ngày, 0–7, mặc định 0 |
| `send_hour_from`, `send_hour_to` | smallint | Khung giờ gửi, mặc định 8–21 |
| `skip_sunday` | boolean, mặc định true | Không gửi Chủ nhật |
| `template_id` | varchar(50), null | ID template ZBS (cảm ơn: 678505) |
| `template_param_map` | jsonb | Ánh xạ tham số template → dữ liệu ERP (`customer_name`, `license_plate`, `order_code`) |
| `active_from` | timestamptz, null | Chỉ xét phiếu hoặc sinh nhật từ mốc này; đặt bằng thời điểm bật |
| `dedupe_days` | smallint, mặc định 7 | Mỗi SĐT tối đa 1 tin của chiến dịch trong N ngày |
| `max_per_phone_30d` | smallint, mặc định 2 | Tổng tin mọi chiến dịch cho 1 SĐT trong 30 ngày (D14) |
| `low_rating_threshold` | smallint, mặc định 3 | Đánh giá ≤ ngưỡng thì báo quản lý |
| `low_rating_notify_user_ids` | uuid[] | Người nhận thông báo đánh giá thấp |
| `voucher_config` | jsonb, null | GĐ2: giá trị, hạn dùng (ngày), tiền tố mã |

### 6.2 `customer_care_messages_garage`: hàng đợi kiêm nhật ký tin (GĐ1)

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `campaign` | varchar(50) | Khóa chiến dịch, hoặc `TEST` cho tin gửi thử |
| `case_id` | uuid, null, FK `cases_garage` | Tin cảm ơn |
| `customer_id` | uuid, FK `garage_customers` | |
| `phone` | varchar(15) | SĐT đã gửi (`84` + 9 số) |
| `dedupe_key` | varchar(120), UNIQUE | `THANKS:<case_id>`, `BIRTHDAY:<customer_id>:<yyyy>` |
| `anchor_at` | timestamptz | Mốc giao xe hoặc ngày sinh nhật |
| `anchor_source` | varchar(30) | `RECEPTION_DELIVERED`, `CASE_DELIVERED`, `CASE_COMPLETED`, `BIRTH_DATE` |
| `scheduled_at` | timestamptz | Thời điểm dự kiến gửi |
| `status` | varchar(30) | `PENDING`, `SENDING`, `SENT`, `DELIVERED`, `UNKNOWN`, `FAILED`, `SKIPPED_*` (`NO_CUSTOMER`, `INVALID_PHONE`, `DEDUPE`, `FREQUENCY`, `OPT_OUT`, `EXPIRED`, `DEV`), `CANCELLED_STALE`, `CANCELLED_DISABLED` |
| `skip_reason` | text, null | Lý do chi tiết |
| `dedupe_of_message_id` | uuid, null | Tin bị gộp trỏ về tin đã gửi |
| `template_id` | varchar(50) | Template đã dùng |
| `template_data` | jsonb | Tham số đã gửi (không chứa token) |
| `tracking_id` | varchar(64), UNIQUE | Gửi kèm ZBS, dùng để ghép webhook |
| `zalo_msg_id` | varchar(64), null | ID tin Zalo trả về |
| `price_estimate` | numeric(12,2), null | Phí ước tính |
| `error_code`, `error_message` | int, text, null | Lỗi Zalo gần nhất |
| `attempts` | smallint, mặc định 0 | Số lần thử |
| `sent_at`, `delivered_at` | timestamptz, null | |
| `voucher_code` | varchar(20), UNIQUE, null | GĐ2 |
| `voucher_expires_at`, `voucher_redeemed_at` | timestamptz, null | GĐ2 |
| `voucher_redeemed_case_id`, `voucher_redeemed_by` | uuid, null | GĐ2 |
| `voucher_discount_amount` | numeric(18,2), null | GĐ2 |

Index: `(status, scheduled_at)` để job gửi lấy tin; `(phone, sent_at)` để chống trùng theo SĐT.

### 6.3 `customer_care_feedbacks_garage`: đánh giá (GĐ1)

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `message_id` | uuid, UNIQUE, FK messages | Mỗi tin 1 đánh giá |
| `case_id` | uuid, null | |
| `customer_id` | uuid | |
| `rating` | smallint | 1–5 sao |
| `comment` | text, null | Lời bình |
| `source` | varchar(20) | `ZALO_RATING` |
| `received_at` | timestamptz | |
| `handling_status` | varchar(20) | `NEW`, `CONTACTED`, `RESOLVED`; đánh giá tốt mặc định `RESOLVED` |
| `handled_by`, `handled_at`, `handling_note` | uuid, timestamptz, text, null | Người xử lý, thời điểm, ghi chú |

### 6.4 `customer_care_opt_outs_garage`: cờ không nhận tin (GĐ1)

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `phone` | varchar(15), null | Chặn theo SĐT |
| `zalo_user_id` | varchar(64), null | Từ `user_withdraw` khi chưa lấy được SĐT |
| `customer_id` | uuid, null | |
| `source` | varchar(20) | `ZALO_WITHDRAW`, `ZALO_BLOCK`, `STAFF` |
| `reason` | text, null | |
| `created_by` | uuid, null | Nhân viên bật cờ |
| `revoked_at`, `revoked_by` | timestamptz, uuid, null | Gỡ cờ |

Unique một phần: `phone` khi `revoked_at IS NULL`; `zalo_user_id` khi `revoked_at IS NULL`.

### 6.5 Bảng có sẵn

| Bảng | GĐ | Thay đổi |
|---|---|---|
| `garage_customers` | 2 | Thêm `birth_date_source` varchar(20), null (`MANUAL`) |
| `cases_garage`, `vehicle_receptions_garage`, `erp_module_categories` | – | Chỉ đọc: `delivered_at`, `completed_at`, `status`, `customer_id`, `case_id`, danh mục loại trừ |

Mọi migration có `down()`. Trước khi viết entity và DTO, chạy `erp-gate-0-precheck` đối chiếu tên và kiểu cột với DB thật.

## 7. API (`api/v2/customer-care-garage`)

| Loại | GĐ | Endpoint |
|---|---|---|
| Quản trị (RBAC `garage_customer_care`) | 1 | `GET settings` (danh sách chiến dịch kèm trạng thái), `GET/PATCH settings/:campaign` (body `enabled`, `delayDays`/`daysBefore`, khung giờ, template…), `POST settings/:campaign/test-send`, `GET messages`, `GET feedbacks`, `PATCH feedbacks/:id/handling`, `GET/POST/DELETE opt-outs`, `GET reports/monthly`, `GET zalo/connection` (chỉ trả trạng thái: hạn token, lần refresh gần nhất, lỗi gần nhất; **không trả token**) |
| Quản trị | 2 | `GET vouchers/:code`, `POST vouchers/:code/redeem` |
| Công khai | 1 | `POST zalo/webhook` (kiểm chữ ký trên body thô, trả 200 trong 2 giây), route trả file xác thực domain (chỉ bật ở dev) |

**Biến môi trường:**
- Cấu hình app và OA: `ZALO_APP_ID`, `ZALO_APP_SECRET` (dùng khi refresh token), `ZALO_OA_ID`, `ZALO_OA_SECRET_KEY` (kiểm chữ ký webhook).
- Token: `ZALO_ACCESS_TOKEN`, `ZALO_REFRESH_TOKEN` (D10, mục 7.1).
- Chế độ dev: `ZALO_SEND_MODE` (`development` | `production`), `ZALO_DEV_ALLOWED_PHONES`.

`.env.example` chỉ ghi tên biến, không có giá trị.

**Bảo mật:**
- Token chỉ nằm trong env và RAM của app; không lưu DB, không log, không trả qua API.
- Refresh token chỉ một luồng trong app (khóa trong RAM). Advisory lock khi xếp tin; `FOR UPDATE SKIP LOCKED` khi gửi.
- Webhook sai chữ ký trả 401.
- Audit khi đổi settings, cờ không nhận tin và trạng thái xử lý đánh giá.
- Đối chiếu `references/security-baseline.md` khi làm controller.

**Rollback:** tắt bằng `enabled=false` của từng chiến dịch hoặc `ENABLE_CRON=false`; migration có `down()`.

### 7.1 Token chỉ dùng env (D10)

- **Khởi động:** đọc `ZALO_ACCESS_TOKEN`, `ZALO_REFRESH_TOKEN` từ env vào RAM. Hạn access token chưa biết nên coi là còn 25h kể từ lúc khởi động; gặp lỗi token thì thử refresh ngay.
- **Đang chạy:** job refresh chạy trước hạn 1 giờ, lấy cặp mới và giữ trong RAM (một luồng, khóa trong RAM). Không ghi file, không ghi DB.
- **Token hỏng** (refresh thất bại hoặc Zalo trả lỗi token):
  - dừng gửi, tin để `PENDING`;
  - gửi **một** thông báo cho admin trên ERP, kèm hướng dẫn: vào API Explorer → chọn OA Access Token → lấy cặp mới → sửa env hoặc secret `<TENANT>_<STAGE>_API_ENV` → deploy lại;
  - log mức error, không kèm giá trị token.
- **Sau khi deploy lại với token mới:** gửi tiếp các tin còn trong hạn N + 2 ngày; tin quá hạn chuyển `SKIPPED_EXPIRED`.
- `GET zalo/connection` trả trạng thái: `OK` / `TOKEN_INVALID`, lần refresh gần nhất, lỗi gần nhất. Không trả token.
- **Giới hạn vận hành:** API chỉ chạy 1 bản. Mỗi lần deploy hoặc restart phải cập nhật lại token, trừ khi chưa có lần refresh nào kể từ lần sửa env gần nhất (trong vòng 25h).

## 8. Tiêu chí chấp nhận (GĐ1)

| AC | Nội dung |
|---|---|
| 1 | Mốc gửi lấy theo D1: phiếu tiếp nhận `DELIVERED` → `cases_garage.delivered_at` → `completed_at`; tin ghi `anchor_source` |
| 2 | Mỗi phiếu đủ điều kiện có đúng 1 tin; phiếu loại trừ, phiếu không có khách garage hoặc SĐT không phải di động thì không có tin và ghi lý do; chạy lại job không tạo tin trùng |
| 3 | Quá N + 2 ngày thì không gửi; mốc trước `active_from` thì không xếp (kiểm bằng fixture vài trăm phiếu cũ) |
| 4 | Mỗi SĐT tối đa 1 tin/7 ngày; phiếu bị gộp ghi `SKIPPED_DEDUPE` trỏ về tin đã gửi |
| 5 | Phiếu bị mở lại, hủy, xóa (kể cả KGara xóa) hoặc chuyển nhóm loại trừ sau khi đã xếp tin thì không gửi (`CANCELLED_STALE`) |
| 6 | Chỉ gửi trong khung giờ, không gửi Chủ nhật; mã lỗi xử lý đúng bảng 4.6 |
| 7 | Webhook sai chữ ký trả 401; trạng thái nhận tin và đánh giá ghi idempotent |
| 8 | Đánh giá ≤ 3 sao hoặc có lời bình tạo đúng 1 thông báo cho từng người nhận cấu hình |
| 9 | -139/-141 và nhân viên bật cờ chặn mọi chiến dịch theo SĐT; `user_withdraw` luôn được lưu và chặn theo SĐT khi lấy được SĐT (mục 4.5); tin đang chờ bị hủy |
| 10 | Token đọc từ env lúc khởi động, refresh trong RAM khi còn chạy (một luồng); Zalo báo token hỏng (-124/-216/-14014…) thì dừng gửi, tin giữ `PENDING`, gửi **một** thông báo cho admin (không lặp mỗi lần job chạy); có token mới và deploy lại thì gửi tiếp tin còn trong hạn N + 2; không log hay trả giá trị token; DB không có cột token |
| 11 | Endpoint quản trị đúng RBAC; chiến dịch tắt thì không xếp tin và hủy tin `PENDING`; bật lại không gửi bù; đổi `delay_days` (1–30) chỉ áp cho tin xếp sau; ngoài khoảng trả 400; mọi thay đổi có audit |
| 12 | Chế độ `development` chỉ gửi tới SĐT trong danh sách cho phép, còn lại `SKIPPED_DEV` |
| 13 | Một SĐT không nhận quá `max_per_phone_30d` tin trong 30 ngày, tính mọi chiến dịch; vượt thì `SKIPPED_FREQUENCY` |
| 14 | Timeout khi gọi Zalo thì `UNKNOWN`, không tự gửi lại; webhook đến sau thì `DELIVERED` |
| 15 | Hai job gửi chạy song song không gửi trùng tin (tin đổi `SENDING` trước khi gọi Zalo) |
| 16 | `test-send` chỉ tới SĐT cho phép, tối đa 5 lần/giờ/người, không tính vào giới hạn 13 |

AC của GĐ2 (sinh nhật, voucher) sẽ viết khi bắt đầu GĐ2, dựa trên mục 4.7.

## 9. Task breakdown (GĐ1)

**Phase 1: DB**

| Task | File chính | AC |
|---|---|---|
| `KINDU-3267` 1.1.1 Tạo bảng settings; seed 2 chiến dịch `THANKS_AFTER_SERVICE`, `BIRTHDAY` ở trạng thái tắt | `src/migrations/…-create-customer-care-settings.ts` | 11 |
| `KINDU-3268` 1.1.2 Tạo bảng messages và feedbacks | `…-create-customer-care-messages.ts` | 2, 4, 7, 8 |
| `KINDU-3269` 1.1.3 Tạo bảng opt-outs | `…-create-customer-care-opt-outs.ts` | 9 |
| `KINDU-3270` 1.2.1 Seed quyền `garage_customer_care` | `…-seed-customer-care-permissions.ts` | 11 |
| `KINDU-3271` 1.2.2 Tạo entity, đăng ký data-source | `entities/*`, `src/db/data-source.ts` | – |

**Phase 2: API**

| Task | File chính | AC |
|---|---|---|
| `KINDU-3272` 2.1.1 Client ZBS: gửi theo SĐT, chế độ development, ánh xạ mã lỗi | `src/v2/core/zalo-oa-core/services/zalo-zbs.client.ts` | 6, 12 |
| `KINDU-3273` 2.1.2 Token: đọc từ env, refresh trong RAM trước hạn 1h, phát hiện token hỏng, báo admin | `…/zalo-token.service.ts` | 10 |
| `KINDU-3274` 2.1.3 Kiểm chữ ký webhook | `…/helpers/zalo-signature.ts` | 7 |
| `KINDU-3275` 2.2.1 Helper SĐT di động `isVnMobile` | `garage-customers/helpers/garage-customer-phone.ts` | 2 |
| `KINDU-3276` 2.2.2 Quy tắc mốc giao xe và chọn phiếu | `helpers/care-anchor.rules.ts`, `helpers/care-candidate.rules.ts` | 1–5 |
| `KINDU-3277` 2.2.3 Chính sách mã lỗi, khung giờ, Chủ nhật, giới hạn tần suất, lỗi mơ hồ | `helpers/care-send.policy.ts`, `helpers/care-frequency.rules.ts` | 6, 13, 14 |
| `KINDU-3278` 2.2.4 DTO | `dto/*.ts` | – |
| `KINDU-3279` 2.3.1 Xếp tin cảm ơn | `services/care-enqueue.service.ts` | 1–4 |
| `KINDU-3280` 2.3.2 Gửi tin: `SENDING` trước khi gọi Zalo, kiểm lại điều kiện lúc gửi | `services/care-dispatch.service.ts` | 5, 6, 12–15 |
| `KINDU-3281` 2.3.3 Phân luồng webhook (`user_feedback`, `user_received_message`, `user_withdraw`) | `services/care-webhook.service.ts` | 7, 9 |
| `KINDU-3282` 2.3.4 Đánh giá: lưu, báo quản lý, trạng thái xử lý | `services/care-feedback.service.ts` | 8 |
| `KINDU-3283` 2.3.5 Cờ không nhận tin | `services/care-opt-out.service.ts` | 9 |
| `KINDU-3284` 2.3.6 Settings, gửi thử, query, báo cáo tháng, Facade | `services/care-settings.service.ts`, `care-query.service.ts`, `care-report.service.ts` | 11, 16 |
| `KINDU-3285` 2.4.1 Job xếp tin, job gửi tin, job refresh token | `jobs/*.ts` | 3, 6, 10 |
| `KINDU-3286` 2.5.1 Controller quản trị | `controllers/customer-care.controller.ts` | 11 |
| `KINDU-3287` 2.5.2 Controller công khai, `rawBody` trong `main.ts`, route xác thực domain cho dev | `controllers/customer-care-public.controller.ts`, `src/main.ts` | 7 |
| `KINDU-3288` 2.5.3 Đăng ký module: `app.module`, `ErpResource`, `.env.example` | 4 file | 11 |

**Phase 3: QC**

| Task | File chính | AC |
|---|---|---|
| `KINDU-3289` 3.1.1 Integration spec luồng cảm ơn (giả lập HTTP Zalo) | `…thanks.integration.spec.ts` | 1–6, 12–16 |
| `KINDU-3290` 3.1.2 Integration spec webhook: đánh giá, báo quản lý, `user_withdraw` | `…webhook.integration.spec.ts` | 7–9 |
| `KINDU-3291` 3.1.3 Smoke trên API đang chạy, không gửi tin thật | `test/smoke/customer-care-garage.smoke.mjs` | 7, 9, 11 |
| `KINDU-3292` 3.1.4 Final gate: commit → pull --rebase → push → CI xanh | – | – |
| `KINDU-3293` 3.2.1 Module skill | `.agents/skills/modules/customer-care-garage/SKILL.md` | – |

Mỗi task kiểm bằng spec riêng (`bunx jest <spec>`); task chỉ có entity hoặc DTO thì kiểm bằng `bunx tsc --noEmit`. Chạy migration (`bun run migration:run`) chỉ sau khi anh OK.

**Phía erp-web** (plan riêng): trang cài đặt, nhật ký tin, danh sách đánh giá có xử lý, quản lý cờ không nhận tin, ô ngày sinh trên form khách, báo cáo tháng.

## 10. Việc phía Zalo và vận hành (điều kiện bật gửi thật)

| Việc | Trạng thái | Chặn |
|---|---|---|
| OA xác thực, gói Tăng trưởng | Đã có | – |
| App Greenway ERP, domain ngrok | Xong | – |
| OA token, liên kết ZBS | Xong | – |
| Người phụ trách cập nhật token trong env sau mỗi lần deploy hoặc restart (D10) | Cần chỉ định | Chặn gửi sau deploy |
| Xác nhận tài khoản ZBS "Blueway Automotives" đúng pháp nhân (Q5) | Cần kiểm tra | **Chặn nạp tiền** |
| Nạp tiền ZBS, đặt người phụ trách và ngưỡng cảnh báo số dư | Chưa (0đ) | Chặn gửi thật |
| Template 678505 được duyệt | Đang duyệt | Chặn gửi thật |
| Cấu hình webhook (sau Task 2.5.2) | Chờ endpoint | Chặn nhận đánh giá |
| Ghi nhận đồng ý nhận tin (D15: chưa làm, dựa vào chặn OA); xem lại với pháp chế trước khi bật GĐ2 sinh nhật | Để sau | Nên xem trước GĐ2 |
| GĐ2: trang chương trình khách hàng thân thiết công khai, template voucher Tag 3, promotion quota > 0 | Chưa | Chặn GĐ2 |

Chỉ bật cron (`enabled=true`) khi: template đã duyệt, số dư > 0, webhook đã cấu hình, và chạy thử ở chế độ `development` đạt.

## 11. Nguồn review

Ba reviewer độc lập ngày 2026-12-05:
- **Vận hành và CSKH:** đề xuất chia 2 giai đoạn, quy trình xử lý đánh giá thấp, kiểm soát voucher, báo cáo KPI.
- **Chính sách Zalo, chi phí, pháp lý:** mã lỗi -115, -1351, -1441, -1471, -1472; webhook `user_withdraw`; điều kiện Tag 3; tài khoản ZBS khác pháp nhân; đồng ý nhận tin; ngày 2 không rẻ hơn ngày 3.
- **Dữ liệu và business rule:** mốc `delivered_at`; kiểm lại điều kiện lúc gửi; chuẩn hóa SĐT; chống trùng; rủi ro ghép user Zalo.

Các điểm em đã tự kiểm chứng:
- `cases_garage.delivered_at` có thật (`base-case.entity.ts`); KGara chiếu cột này từ `ngayGiaoXeFull` (`kgara-case.field-map.ts:38`).
- `vehicle_receptions_garage.delivered_at` và `case_id` có thật.
- Trong tài liệu Zalo đã crawl: -115 là hết số dư, có mã -1351 và có sự kiện `user_withdraw`.

## 12. Plane (project KINDU)

### 12.1 🔎 Tiền lệ trên Plane (quét 2026-12-05)

Lọc theo tiêu đề work item (`title ~` zalo, customer-care, garage-customers, sinh nhật, đánh giá, khách garage) và danh sách module.

| Kết quả | Ghi chú |
|---|---|
| Không có work item hay module nào về Zalo, chăm sóc khách, đánh giá, sinh nhật | Tạo mới |
| `KINDU-1675` "[cases-garage-core] 0. Rule erp-api-structure…" | Khớp chữ "đánh giá" nhưng không liên quan |
| Module `garage-customers` (đã commit `518ea7f2`) chưa có trên Plane | Ngoài phạm vi plan này |

Hàm `search` của Plane trả rỗng ngay cả với từ khóa có thật trong project, nên em dùng PQL `title ~` để quét.

### 12.2 Cấu trúc đã tạo (2026-12-05)

- **Module:** `customer-care-garage`.
- **Cycle:** `Phase: Zalo chăm sóc khách garage GĐ1 - DB, API, QC (2028-01-24)`, từ 2028-01-24 đến 2028-02-04 (10 ngày làm việc). Project đang tắt parallel cycles nên cycle mới nối sau cycle cuối (`Invoices Finance V2`, kết thúc 2028-01-21).
- **State:** tạo ở `Backlog`; gắn cycle thì chuyển `Todo`; bắt đầu làm thì `In Progress`; verification PASS thì `Done`.
- **Story và Task** (mọi item có `start_date` và `target_date` nằm trong cycle):

| Story | Task con (theo mục 9) |
|---|---|
| `KINDU-3264` `[customer-care-garage] 1. DB` | 1.1.1, 1.1.2, 1.1.3, 1.2.1, 1.2.2 |
| `KINDU-3265` `[customer-care-garage] 2. API` | 2.1.1–2.1.3, 2.2.1–2.2.4, 2.3.1–2.3.6, 2.4.1, 2.5.1–2.5.3 |
| `KINDU-3266` `[customer-care-garage] 3. QC` | 3.1.1–3.1.4, 3.2.1 |

Tên task theo mẫu `[customer-care-garage] X.Y.Z <tên>`, khớp mục 9. Identifier đã ghi vào cột Task của mục 9. Cả 30 item đã gắn module và cycle, đang ở `Todo`. GĐ2 và phần erp-web tạo story riêng khi bắt đầu.

## 13. Để sau (không làm trong plan này, chốt 2026-12-05)

Anh chốt tạm thời chỉ gửi ZBS theo SĐT. Các ý dưới đây đã phân tích nhưng chưa làm:

| Ý | Lợi ích | Lý do để sau |
|---|---|---|
| Gửi Tin Tư vấn khi khách tương tác OA trong 7 ngày (0đ) | Tiết kiệm khoảng 12–18 nghìn/tháng | Phải ghép user Zalo với khách; Tin Tư vấn không có nút chấm sao nên phải làm thêm form web; gửi khảo sát chủ động là vùng xám về chính sách |
| Ghép user Zalo với khách: khách nhắn mã phiếu vào OA (cách chính), nhân viên gắn tay (dự phòng), widget cấp tương tác (chưa chắc gói Tăng trưởng dùng được), chia sẻ thông tin (khớp đúng SĐT) | Gửi rẻ hơn, `user_withdraw` và trả lời của khách gắn được đúng khách | Khối lượng thêm khoảng 3–4 ngày |
| Form xin thông tin khi khách quan tâm OA, lấy ngày sinh từ Zalo | Có thêm ngày sinh cho chiến dịch sinh nhật | SĐT khách tự khai không kiểm chứng được; khai SĐT người khác sẽ ghi sai hồ sơ |
| Từ khóa "HUY" để khách tự hủy nhận tin | Khách chủ động opt-out | Webhook tin nhắn chỉ có user_id, cần ghép user trước |
| Chiến dịch phiếu bảo hành: tin kích hoạt bảo hành (và xử lý riêng phiếu làm lại) | Thêm kênh chăm sóc; khách nhận thông tin bảo hành qua Zalo | Chưa có field hoặc danh mục nhận biết phiếu bảo hành; cần template riêng và quy tắc riêng. Khi làm: thêm chiến dịch `WARRANTY_ACTIVATION` vào bảng settings (cùng cơ chế bật/tắt) |

## 14. Ghi chú triển khai (2026-12-05)

Lệch so với plan, đã chốt khi làm:

- Tích hợp Zalo đặt ở `src/v2/modules/zalo-oa` thay cho `core/zalo-oa-core`, vì `src/v2/core` chỉ chứa lớp trừu tượng.
- Không làm route xác minh domain: Zalo đòi file ở gốc domain, nên đây là bước vận hành (mục 10).
- D7: mã "INTERNAL" trong plan không có trong DB; loại trừ thật dùng `KY_GUI_NOI_BO`, `KY_GUI`, `NOI_BO`, `OJ`, `OJ_NGOAI`, `account_key = 'OJ'`, `exclude_from_reports`.
- Các bảng có thêm cột `extra_data` (yêu cầu của `CoreBaseEntity`).
- `BIRTHDAY` có dòng cài đặt nhưng API chặn bật (GĐ2).
- `template_param_map` của `THANKS_AFTER_SERVICE` để rỗng; phải ánh xạ tham số template 678505 trước khi bật.
- Role "Quản lý" chỉ có quyền read trên `garage_customer_care`, nên chưa cập nhật được xử lý đánh giá. Cần chốt có cấp update hay không.

Việc phía Web (erp-web):

- Đã làm: target thông báo trong `notificationTargetRoutes.ts`; trang `/garage-customer-care` (adminOnly, 5 tab: cài đặt, nhật ký tin, đánh giá, không nhận tin, báo cáo tháng).

Bằng chứng (2026-12-05, DB `erp_greenway_staging`):

- Migration 4/4 đã chạy.
- `bun run type:check` pass; eslint sạch.
- Jest module 59/59 pass; Jest toàn repo: 924 suite pass. Riêng `bank-statement-export-background` lỗi khi chạy song song nhưng chạy riêng thì pass, không liên quan module này.
- Smoke `test/smoke/customer-care-garage.smoke.mjs` 22/22 PASS.
- Chưa gửi tin Zalo thật (chưa có token và template param map).

Bổ sung khi làm Web (2026-12-05):

- API thêm `GET notify-recipients` để chọn người nhận báo đánh giá thấp. Bộ lọc list đổi sang nhiều giá trị (CSV), giá trị sai trả 400.
- Sửa lỗi: truy vấn admin nhận cảnh báo dùng bảng `users` (không tồn tại), đổi sang `users_management`.
- Bằng chứng Web: `bun run type:check` pass; eslint sạch; test module 14/14; toàn repo 951 file, 4471 test pass. E2E `e2e/customer-care-garage.e2e.mjs` 17/17 PASS trên DB `erp_greenway_staging`, gồm tạo rồi gỡ cờ cho SĐT test.

Bổ sung 2026-12-07:

- Webhook luôn trả 200 (Zalo chỉ lưu Webhook URL khi nhận 200); sai chữ ký thì bỏ qua (`REJECTED`). Log mọi webhook ra console và file JSON Lines khi đặt `ZALO_WEBHOOK_LOG_FILE` (không ghi dữ liệu khách).
- "Gửi ngay" trong Nhật ký tin: `POST messages/:id/send-now`, chỉ tin `PENDING`, chặn ngoài khung giờ (user chốt), dùng chung `processOne` với job; Web thêm row action và modal xác nhận.
- Bằng chứng: Jest module 79/79; smoke 24/24 PASS (DB `erp_greenway_staging`); Web: test 953 file, 4480 test pass, type check và eslint sạch.
