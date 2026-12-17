---
name: customer-care-garage
description: Chăm sóc khách garage qua Zalo OA (ZBS template gửi theo SĐT). API v2 `api/v2/customer-care-garage`, module `src/v2/modules/customer-care-garage` và tích hợp Zalo `src/v2/modules/zalo-oa`. Gồm tin cảm ơn sau dịch vụ (xếp tin, gửi theo lô, mã lỗi Zalo), đánh giá của khách, cờ không nhận tin, webhook Zalo, gửi thử, báo cáo tháng. Đọc trước khi sửa luồng gửi tin Zalo, cài đặt chiến dịch hoặc webhook.
---

# Module: Chăm sóc khách garage qua Zalo (`customer-care-garage`)

Plan gốc: `.agents/plans/zalo-customer-care-garage/implementation_plan.md` (Plane KINDU-3264..3293). Giai đoạn 1 chỉ có chiến dịch `THANKS_AFTER_SERVICE`; `BIRTHDAY` có dòng cài đặt nhưng chưa cho bật.

## 1. Vị trí code

- `src/v2/modules/zalo-oa`: cấu hình (`zalo-oa.config.ts`, đọc env `ZALO_*`), token (`ZaloTokenService`, giữ trong RAM, refresh 1h trước hạn, refresh token dùng một lần), gửi ZBS (`ZaloZbsClient`), tra SĐT user (`ZaloOaUserClient`), chữ ký webhook (`helpers/zalo-signature.ts`), bảng mã lỗi (`helpers/zalo-error.policy.ts`). Đặt ở `modules` (không phải `core`) vì `src/v2/core` chỉ chứa lớp trừu tượng.
- `src/v2/modules/customer-care-garage`: Facade `CustomerCareGarageService`, sub-service trong `services/`, luật thuần trong `helpers/` (có spec), job trong `jobs/customer-care.jobs.ts`.
- Đăng ký: `src/app.module.ts` (`CustomerCareGarageModule`), entity trong `src/db/data-source.ts`, quyền `ErpResource.GARAGE_CUSTOMER_CARE = 'garage_customer_care'`, `src/main.ts` giữ body thô (`req.rawBody`) cho route webhook (`ZALO_WEBHOOK_PATH`).

## 2. Bảng (migration `20261205130000..130300`)

- `customer_care_settings_garage`: một dòng cho mỗi chiến dịch (`key` unique). Cột chính: `enabled`, `delay_days` (1–30), `days_before` (0–7), `send_hour_from/to` (giờ VN, from < to), `skip_sunday`, `template_id`, `template_param_map` (jsonb: tên tham số template → nguồn dữ liệu), `active_from`, `dedupe_days`, `max_per_phone_30d`, `low_rating_threshold`, `low_rating_notify_user_ids` (uuid[]).
- `customer_care_messages_garage`: mỗi tin một dòng, kể cả tin bị bỏ qua (`SKIPPED_*`) để báo cáo. `dedupe_key` unique (`THANKS:<case_id>`), `tracking_id` unique (32 ký tự hex, gửi kèm Zalo để ghép webhook), `status` (15 giá trị, xem `entities/customer-care.enums.ts`), `attempts`, `zalo_msg_id`, `extra_data.expiresAt`.
- `customer_care_feedbacks_garage`: một đánh giá cho mỗi tin (`message_id` unique), `handling_status` NEW / CONTACTED / RESOLVED.
- `customer_care_opt_outs_garage`: cờ theo SĐT hoặc Zalo user_id; unique partial khi `revoked_at IS NULL`; gỡ cờ bằng `revoked_at`, không xóa dòng.
- Quyền seed: chép read/create/update/delete từ resource `garage` sang `garage_customer_care`. Role "Quản lý" chỉ có read nên không cập nhật được xử lý đánh giá.

## 3. Luồng tin cảm ơn

1. **Xếp tin** (`CareEnqueueService.enqueueThanks`, cron 08:00 VN, advisory lock `72031001`): phiếu `COMPLETED` có mốc giao xe (phiếu tiếp nhận DELIVERED → `delivered_at` phiếu → `completed_at`) rơi vào ngày N trước, trong hạn N + 2 ngày và sau `active_from`. Loại phiếu ký gửi/nội bộ/OJ (`classification` IN KY_GUI_NOI_BO, KY_GUI, NOI_BO, OJ, OJ_NGOAI; `account_key = 'OJ'`; `exclude_from_reports`). Khách còn phiếu mở (INTAKE/QUOTED/IN_PROGRESS) thì hoãn. Cùng SĐT trong lô chỉ gửi phiếu giao sau cùng.
2. **Gửi** (`CareDispatchService.dispatchDue`, mỗi 10 phút, lô 20): hết hạn → `SKIPPED_EXPIRED`; nhận lô bằng `FOR UPDATE SKIP LOCKED`, đổi `SENDING` và commit trước khi gọi Zalo; kiểm lại phiếu/SĐT/cờ/tần suất; gửi; ghi kết quả theo `helpers/care-send.policy.ts`. Lỗi dừng lô (token, số dư, cấu hình, template) trả tin còn lại về `PENDING` và báo admin; OA bị chặn tắt mọi chiến dịch. Mất kết nối không rõ kết quả → `UNKNOWN`, không tự gửi lại.
3. **Webhook** (`POST zalo/webhook`, công khai): chữ ký `X-ZEvent-Signature = mac=sha256(appId + rawBody + timestamp + oaSecretKey)`. Luôn trả 200 (Zalo cần 200 khi lưu URL); sai chữ ký thì bỏ qua (`REJECTED`). Kết quả: FEEDBACK, NOT_MATCHED, IGNORED, REJECTED, DELIVERED, WITHDRAW; đặt `ZALO_WEBHOOK_LOG_FILE` để ghi từng sự kiện ra file JSON Lines (`helpers/care-webhook-log.ts`). Đánh giá ghép tin theo `tracking_id`, rồi `msg_id`; lời bình = `note` + `feedbacks` nối bằng "; ". Ở `ZALO_SEND_MODE=development` Zalo có vẻ không bắn `user_received_message`/`user_feedback` cho tin thật (chưa xác nhận qua tài liệu). `user_received_message` → `DELIVERED`; `user_feedback` → ghi đánh giá, báo người nhận (rỗng thì báo admin); `user_withdraw` → cờ theo user_id, tra SĐT chạy nền.
4. **Bật chiến dịch** cần: template, `template_param_map` không rỗng, `delay_days`, token OK. Tắt thì `PENDING` → `CANCELLED_DISABLED`.

## 4. Route (`api/v2/customer-care-garage`, guard JWT + RBAC `garage_customer_care`)

`GET settings`, `GET settings/:campaign`, `PATCH settings/:campaign` (audit trước/sau), `POST settings/:campaign/test-send` (SĐT phải nằm trong `ZALO_DEV_ALLOWED_PHONES`, 5 lần/giờ/người), `GET messages`, `POST messages/:id/send-now` (quyền update; chỉ tin `PENDING`, bỏ qua `scheduledAt` nhưng 409 khi chiến dịch tắt, ngoài khung giờ, token lỗi hoặc tin đang được job giữ; gửi qua cùng `processOne` của job), `GET feedbacks`, `PATCH feedbacks/:id/handling`, `GET opt-outs`, `POST opt-outs`, `DELETE opt-outs/:id` (gỡ cờ), `GET reports/monthly?month=YYYY-MM`, `GET zalo/connection` (không trả token), `GET notify-recipients` (quyền update; user ACTIVE trong `users_management`, tối đa 500). List trả dạng v2 `{ items, pagination }`, bản ghi đơn `{ data }`. Response DTO Swagger ở `dto/customer-care-response.dto.ts` (`@ApiOkResponse` cho mọi route); không trả entity, đánh giá đi qua `toCareFeedbackResponse` trong `helpers/customer-care.mapper.ts`. Lọc `status`, `campaign`, `handlingStatus`, `source` nhận nhiều giá trị (CSV).

## 5. Cấu hình và vận hành

- Token chỉ để trong env (`ZALO_ACCESS_TOKEN`, `ZALO_REFRESH_TOKEN`), không lưu DB. Token mới sau refresh chỉ nằm trong RAM: khởi động lại tiến trình sau hơn 25h thì cần token mới trong env.
- `ZALO_SEND_MODE` mặc định `development` (chỉ gửi tới SĐT trong `ZALO_DEV_ALLOWED_PHONES`, Zalo chỉ giao tới quản trị viên OA).
- Job chạy khi `isCronEnabled()` (production hoặc `ENABLE_CRON=true`).
- Xác minh domain cho webhook là việc vận hành (file ở gốc domain), API không có route này.
- Thông báo dùng target `CUSTOMER_CARE_GARAGE` (mở `?tab=settings`) và `CUSTOMER_CARE_FEEDBACK_GARAGE` (mở `?tab=feedbacks&open=<id>`), đã map trong erp-web `notificationTargetRoutes.ts`.
- Admin nhận cảnh báo: `users_management` có email `admin%@liouni.com`.

## 6. Test

- Unit: `helpers/*.spec.ts`, `services/*.spec.ts` (settings, enqueue, dispatch, webhook, feedback, opt-out, test-send, reception-notice), `zalo-oa/**/*.spec.ts`, spec cho các migration.
- Integration: `services/care-thanks.integration.spec.ts` (xếp tin → gửi → DELIVERED, chặn OA, rút đồng ý, phiếu đổi trạng thái) và `services/care-webhook.integration.spec.ts` (đánh giá, báo quản lý, chữ ký sai, withdraw). Chạy service thật trên DB trong bộ nhớ `testing/care-memory-db.testing.ts` (gặp câu SQL lạ thì throw), dựng bằng `testing/care-flow.testing.ts`; chỉ giả HTTP Zalo, token, đọc phiếu RO. Đổi truy vấn SQL của service thì phải bổ sung `matchSql` tương ứng.
- Smoke: `test/smoke/customer-care-garage.smoke.mjs` (không gửi tin thật; tạo rồi gỡ một cờ cho SĐT giả).
- Web: trang `/garage-customer-care` (adminOnly), code ở `erp-web/src/v2/core/customer-care-garage` và `src/v2/modules/customer-care-garage`; E2E `bun run e2e:customer-care-garage` (tài khoản ai-test-admin).
