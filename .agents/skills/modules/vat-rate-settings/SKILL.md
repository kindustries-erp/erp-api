---
name: vat-rate-settings
description: Thuế suất VAT mặc định theo ngày hiệu lực (API V2) - bảng `vat_rate_settings`, route `/api/v2/vat-rate-settings`, helper `findDefaultVatRate` dùng cho phiếu dịch vụ, nháp hóa đơn, SInvoice.
---

# `vat-rate-settings` (API V2)

Không viết cứng thuế suất VAT mặc định trong code. Cần mức mặc định thì gọi `findDefaultVatRate(manager, at?)`.

## Dữ liệu
- Bảng `vat_rate_settings` (migration `20261231100000`, KINDU-6957): `rate`, `effective_from`, `is_deleted`. Mỗi ngày chỉ một mức chưa xóa. Dữ liệu ban đầu: 8% từ 2025-07-01, 10% từ 2027-01-01.
- `pickVatRate(rows, day)`: mức có ngày hiệu lực gần nhất không sau `day`; `day` trước mọi mức thì lấy mức đầu tiên; bảng trống trả `null`. Ngày tính theo giờ Việt Nam (`vnDay`).
- Mức hợp lệ: `VAT_PERCENT_RATES` ở `src/v2/core/engines/sinvoice/sinvoice-payload.builder.ts` (0, 5, 8, 10), danh sách gốc duy nhất của API.

## Endpoints
- `GET /`: chỉ cần đăng nhập. `POST /`, `PATCH /:id`, `DELETE /:id`: `COMPANY_PROFILE` `UPDATE`.
- Trùng ngày trả 409, xóa mức cuối cùng trả 400, xóa là xóa mềm.

## Nơi dùng
- `cases-garage`: tiền bảo hiểm của phiếu và nháp hóa đơn, theo `completedAt` (chưa có thì hôm nay). Dòng đã có thuế suất giữ nguyên. Phiếu NATIVE đổi `completedAt` thì tính lại.
- `src/sinvoice/sinvoice.service.ts`: dòng nháp trống, theo hôm nay.
