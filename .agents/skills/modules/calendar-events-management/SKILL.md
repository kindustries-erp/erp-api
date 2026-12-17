---
name: calendar-events
description: Module Backend V2 Lịch sự kiện toàn công ty (`calendar_events`, `/api/v2/calendar-events` + `/api/v2/calendar-events/:id/attachments`), tích hợp `file-attachments-core` (`FileOwnerType.CALENDAR_EVENT`).
---

# Calendar Events (API V2)

- **Bảng DB**: `calendar_events` (migration `20261202063800-create-calendar-events.ts`, soft delete `is_deleted`).
- **Controllers**:
  - `CalendarEventsController` (`/api/v2/calendar-events`): `GET /` dùng `JwtAuthGuard`; `POST`, `PATCH`, `DELETE` dùng `JwtAuthGuard` + `CoreRbacGuard` (`ErpResource.CALENDAR_EVENTS`).
  - `CalendarEventAttachmentsController` (`/api/v2/calendar-events/:id/attachments`): `GET`, `GET /zip`, `GET /:attachmentId/download-url` (`inline=true` cho preview) dùng `JwtAuthGuard`; `POST` (multi-file upload) và `DELETE` dùng `CoreRbacGuard` (`CALENDAR_EVENTS:UPDATE`).
- **Tích hợp `/file-attachments`**: `CalendarEventFileOwnerPolicy` đăng ký `FileOwnerType.CALENDAR_EVENT`. Khi `softDelete` sự kiện, tự động soft-delete các `file_attachments` đang active của sự kiện đó để chuyển sang tab `Đã xóa` trên `/file-attachments`.
