# Walkthrough: spreadsheet-core / spreadsheet-personal, menu chuột phải, trỏ ô, thao tác Excel

Story KINDU-3887 (21 task, KINDU-3888 → KINDU-3910). Chưa commit.

## Đã làm

- **DB + API**:
  - Bảng `personal_spreadsheets` đổi thành `spreadsheet_personal`; migration có `down`, đã chạy trên `erp_demo`.
  - `src/v2/core/spreadsheet-core` chỉ chứa base: enum, types, abstract entity, DTO `@IsEnum`, xlsx engine.
  - Module `src/v2/modules/spreadsheet-personal`: Facade + query/command service, route `api/v2/spreadsheet-personal`, thêm field `strike`, `freezeCol`.
- **Web, cấu trúc**:
  - `core/spreadsheet-core` chứa engine, UI, hook và locale; module chỉ giữ API, page, drawer, config và locale riêng.
  - PageKey `spreadsheet-personal`; slug cũ đưa vào `LEGACY_SLUGS`.
  - Enum thay literal union.
- **V2**:
  - Toolbar có active state (`TONE.toolActive`, `aria-pressed`).
  - Radius 2 mức: khung `rounded-xl`, control `rounded-md`.
  - `V2Combobox` cho định dạng số và cỡ chữ; `V2Tooltip` cho ô lỗi; trang bọc `V2PageLayout`.
- **Excel**:
  - Chèn/xóa dòng, cột (dời tham chiếu, `#REF!`); fill handle; Ctrl+F/H.
  - Phím tắt: Ctrl+Shift+V, Ctrl+Enter, Ctrl+5, Ctrl+Shift+1/3/4/5.
  - Tự giãn cột (double-click mép header); cố định dòng + cột.
  - Thêm 16 hàm mới; YEAR/MONTH/DAY nhận tham số; trợ giúp hàm theo nhóm.
- **Công thức**:
  - Gợi ý hàm render qua portal nên không bị cắt.
  - Point mode: mũi tên, Shift+mũi tên, F2; chế độ ENTER/EDIT.
- **Menu chuột phải** (ô, header cột, số dòng): `V2ContextMenu` thêm hiển thị phím tắt.

## Sửa phát sinh ở 6.2.1 (E2E bắt được)

- `V2PageLayout`:
  - Thêm prop `contentClassName`.
  - Trang bảng tính truyền `gap-1.5 pb-0`, vì `pb-4` cứng làm khoảng cách dưới 22px ≠ trên 6px.
- Fill handle:
  - Ô có `overflow-hidden` nên cắt 3/4 handle khi handle nằm ở `-bottom-1 -right-1`.
  - Đổi sang `bottom-0 right-0`.
- E2E F5:
  - Reload cùng tab ghi lại nháp lúc `pagehide`, nên chưa thật sự gọi server.
  - Thêm bước mở `?id=` ở tab mới để buộc gọi `GET /api/v2/spreadsheet-personal/:id`.

## Verify (lần chạy cuối, 09/12/2026)

- Web:
  - vitest (core, module, context menu, page layout): 47 files, 180 tests PASS.
  - tsc, eslint `--max-warnings=0`, prettier: sạch.
- API:
  - `type:check` PASS.
  - scanner `--strict` trên 2 thư mục: exit 0, không vi phạm Clean DI.
- E2E `bun run e2e:spreadsheet-personal` (API 10001, web 5171, DB `erp_demo`): 21/21 PASS.

## Còn lại / lưu ý

- Slug cũ `/personal-spreadsheets` mở đúng trang nhưng thanh địa chỉ vẫn giữ slug cũ. `App.tsx` chỉ chuẩn hóa URL cho `loans` và `erp-invoices`; áp chung cho mọi `LEGACY_SLUGS` là việc riêng.
- AFFiNE chưa cập nhật.
- Chưa commit/push.
