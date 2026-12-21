# Ẩn và ngắt đồng bộ từ KGara (erp-api + erp-web)

Track: T2 (có chạm garage V1 đang dùng). Structure: /erp-ui-structure (web), API không tách service.
Consistency Check: thay chốt 2026-12-03 "V1 giữ làm cầu sync KGara". Duyệt 2026-12-20.
Hướng dẫn: N/A (chỉ bỏ thao tác; sửa các trang còn nhắc đồng bộ).
Plane: KINDU-5634 (Story 6), KINDU-5635..5648. Module `garage-kgara-sync`.

## Quyết định

- **Giữ toàn bộ code đồng bộ KGara**, chỉ gắn `@deprecated` (lý do, ngày) và khóa lại. Không biến code thành comment `//`.
- Cron KGara đã gỡ từ KINDU-4991 (đã kiểm `erp-master`, staging, production: không còn `KgaraSyncScheduler`). Thêm test chống gắn lại.
- Ba lớp khóa: công tắc UI `KGARA_SYNC_UI_ENABLED=false`; API `KGARA_API_ENABLED` mặc định tắt, mọi API đồng bộ trả 410; `KgaraClientService` không gửi request nào khi cờ tắt.
- Giữ dữ liệu `kgara_*`, lịch sử đồng bộ, nhãn nguồn gốc phiếu. Không đụng đồng bộ hóa đơn Cổng Thuế, đồng bộ bút toán, tạo phiếu hoa hồng.
- Hai script `kgara-reconcile-cases`, `backfill-kgara-classification` để nguyên (chỉ chạy tay).
- Ngoài phạm vi: staging, production, xóa tài khoản KGara khỏi env. Trước khi lên production đếm số phiếu chưa tải đủ chi tiết.

## Task

- 2.1.1 Cờ `KGARA_API_ENABLED`, chặn ở `kgara-client.service.ts` trước khi lấy token. Verify: jest kgara-client.
- 2.1.2 410 cho `POST sync/*` V1, job mọi chi nhánh, `legacy-case-sync.port.ts`. Verify: jest controller V1/V2, bulk sync, port.
- 2.1.3 `kgara-case-lookup.service.ts`: cờ tắt thì không tải chi tiết và giá vốn từ KGara. Verify: jest case-lookup.
- 2.1.4 `@deprecated` và test không có lịch chạy gọi đồng bộ KGara.
- 3.1.1 Công tắc UI; tab Tổng quan và Hoạt động garage đổi nút chính thành Xuất Excel.
- 3.1.2 Tab Bảng kê phụ tùng và công: tương tự.
- 3.1.3 Ẩn mục đồng bộ ở chi tiết phiếu V1, danh sách theo tháng, chi tiết khách.
- 3.2.1 Ẩn nút ở chân chi tiết phiếu V2.
- 3.2.2 `@deprecated` drawer, hook, API client V1/V2.
- 3.2.3 Sửa cảnh báo "Cần đồng bộ lại chi tiết" và trang hướng dẫn.
- 4.1.1 Smoke 410 và phiếu thiếu chi tiết; sửa `garage-cost-export`, `garage-date-parity`.
- 4.1.2 E2E `garage-kgara-sync-off` có ảnh (`erp_demo`, `ai-test-*`).
- 4.1.3 Skill, `.env.example`, memory, AFFiNE.
- 4.1.4 `type:check` hai repo, `/erp-local-changes-audit`. Commit/push chờ yêu cầu.

## Tiêu chí chấp nhận

- AC-1 V1, V2 không còn chỗ bấm đồng bộ. AC-2 API đồng bộ trả 410, không request ra KGara. AC-3 Xuất Excel và sơ đồ quy trình còn dùng được ở 3 tab. AC-4 Phiếu cũ thiếu chi tiết vẫn mở được. AC-5 Không còn câu bảo bấm đồng bộ.

## Rollback

`KGARA_API_ENABLED=true` + restart; công tắc web `true` + deploy lại. Không có migration.

## ⏸️ Session Checkpoint (2026-12-21)

- **Xong:** 2.1.1 → 4.1.4 (KINDU-5634..5648). Smoke và E2E ALL PASS trên `erp_demo`.
- **Chưa làm:** commit, push (chờ yêu cầu); staging, production (ngoài phạm vi).
- **Còn mở:** `GarageDebtsDashboardTab.test.tsx` đỏ sẵn khi chạy `VITEST_ALL=1`; người dùng thường không có nút tạo phiếu ở V1.
