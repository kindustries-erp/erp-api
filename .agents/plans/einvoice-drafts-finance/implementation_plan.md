# Hóa đơn nháp SInvoice dùng chung: Kế Hoạch Triển Khai (erp-api + erp-web)

Tách quy trình hóa đơn nháp khỏi garage để `/invoices-v2` cùng dùng, một bảng nháp chung cho mọi nguồn.

Track: N/A (V2)
Structure: /erp-api-structure + /erp-ui-structure
Hướng dẫn: cần, làm ở Task 4.1.1
Plane: KINDU-5890 (Story 1), KINDU-5891 (Story 2), module `einvoice-drafts-finance`
RequestFeedback: false (user chốt 2026-12-22)

## Quyết định của user (2026-12-22)
- Phương án B: một bảng nháp chung theo loại chứng từ + ID chứng từ (`GARAGE_CASE`, `MANUAL`).
- `/invoices-v2`: tạo nháp bằng cả nhập tay và chọn phiếu garage; tab nháp hiện mọi nguồn.
- Cập nhật nháp: bắt buộc xóa tay nháp cũ trên SInvoice trước.
- Không lưu nháp vào `finance_invoices` (chưa có số; đồng bộ Cổng Thuế về sẽ thành hai bản ghi).

## Thiết kế
- Core `src/v2/core/engines/sinvoice`: entity khung, helper thuần, `AbstractEinvoiceDraftService`, hợp đồng `EinvoiceDraftSource` (module chứng từ cài). Không có bảng, không import module/V1.
- Module `einvoice-drafts-finance`: bảng `einvoice_drafts_finance`, đọc tài khoản SInvoice, service cụ thể.
- `cases-garage` cài `EinvoiceDraftSource`, giữ nguyên route và response `api/v2/cases-garage/:id/einvoice-drafts`.
- Migration đổi tên bảng cũ (giữ dữ liệu); `down` từ chối nếu đã có nháp không thuộc garage.

## Task
### Story 1 (KINDU-5890)
- [x] 1.1.1 Entity khung và entity cụ thể (KINDU-5892)
- [x] 1.2.1 Migration (KINDU-5893)
- [x] 2.1.1 Helper sang core (KINDU-5894)
- [x] 2.1.2 Tách đọc tài khoản (KINDU-5895)
- [x] 2.2.1 Quy trình dùng chung, spec bằng chứng từ giả (KINDU-5896)
- [x] 2.2.2 Garage dùng phần chung (KINDU-5897)
### Story 2 (KINDU-5891)
- [x] 2.3.1 API danh sách, tạo và cập nhật nháp nhập tay (KINDU-5898)
- [x] 2.3.2 Nối nháp đã phát hành với hóa đơn đồng bộ về (KINDU-5899)
- [x] 3.1.1 Web: tab Hóa đơn nháp (KINDU-5900)
- [x] 3.1.2 Web: form nhập tay và chọn phiếu garage (KINDU-5901)
- [/] 4.1.1 Smoke, E2E, hướng dẫn, skill (KINDU-5902)

## ⏸️ Session Checkpoint (2026-12-22)
- **Trạng thái**: code, migration staging và QC tự động xong; chưa commit (chờ user yêu cầu).
- Migration `20261222140000` đã chạy trên `erp_greenway_staging`, 18 nháp giữ nguyên. Các DB khác chưa chạy.
- API: tsc, eslint sạch; jest `cases-garage` 1350 pass, 4 skipped; `einvoice|sinvoice|boundar|naming` 586 pass. Smoke danh sách chung 9/9, smoke phiếu garage 15/15 (không gọi Viettel). Phần gọi Viettel thật của nháp nhập tay chạy một lần, đạt.
- Web: tsc sạch, vitest 330 pass; E2E `invoice-drafts` và `garage-case-einvoice` PASS.
- **Chưa kiểm**: xóa nháp trên web SInvoice rồi bấm "Đã xóa, tạo nháp mới" (cần người thao tác trên SInvoice).
- **Cần dọn**: nháp thử `HDN-261222-DAB1B8-KH1-56c15b` trên SInvoice.
- Hướng dẫn: `erp-web/e2e/.artifacts/invoice-drafts-guide/HUONG-DAN-HOA-DON-NHAP.md` (gitignored, chỉ có ở máy chạy).
