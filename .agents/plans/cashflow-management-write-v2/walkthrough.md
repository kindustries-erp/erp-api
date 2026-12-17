# Walkthrough: Dòng tiền V2 đợt 2, phần API (Excel kèm hóa đơn link-only)

Story KINDU-4283, Task 1.1.1 đến 1.3.1. Ngày 2026-12-12. Không có migration.

## Đã làm
- `helpers/cashflow-management-export.sql.ts`: thêm `EXPORT_LINKS_SQL` (link tra cứu `cashflow_invoice_links`, cùng alias cột với `EXPORT_NETOFF_SQL`, bỏ link đã xóa mềm).
- `services/cashflow-management-export.service.ts`: `mergeInvoiceDetails` gộp NET_OFF và LINK, loại trùng theo `dòng:hóa đơn` (giữ dòng cấn trừ), sắp theo ngày hóa đơn. `produce` chạy 3 truy vấn song song.
- Dòng LINK có `netOffAmount = 0` (không phải NULL): `BankStatementExcelBuilder` tính `Number(x) || 0`, nên không phải sửa builder V1 và layout 25 cột không đổi.
- `date_to`: không đổi code. `trans_date` là kiểu `date` (ngày VN) và so sánh gồm hai đầu, nên `date_to` ngày trần đã gồm ngày cuối. Chỉ thêm assert `>=`/`<=` vào `cashflow-management-query.service.spec.ts` để giữ hành vi.
- Smoke: thêm mục C2b (xuất Excel sau khi link hóa đơn, kiểm số hóa đơn LINK trong file).

## Kiểm chứng
- `bunx tsc --noEmit` sạch. `jest cashflow-management-export.service.spec.ts` 7/7, `cashflow-management-query.service.spec.ts` 12/12.
- Smoke `test/smoke/cashflow-vouchers-management.smoke.mjs` với `CASHFLOW_SMOKE_WRITE=1`, API cổng 10009, DB `erp_demo`: 61/61 PASS.

## Phát hiện khi làm phần web (ghi lại để đợt sau)
- `POST import` từ chối field `sourceType` (400, `forbidNonWhitelisted`).
- Parser sổ quỹ `parseCashXlsx` cần dòng tiêu đề có "STT" và "Ngày giao dịch"; header "Số tham chiếu" bị nhận nhầm là cột Chi (chứa "chi"). Template mẫu của V1 parse ra 0 dòng.
- Không có route xóa từng dòng nhập tay (V1 lẫn V2); dòng thử phải xóa mềm bằng SQL.
- Cùng tham số xuất thì API tái dùng file cũ (`reused`), kể cả khi vừa thêm dòng.
- Dòng `[SMOKE]` của hai lần chạy smoke trên `erp_demo` chưa xóa mềm (chờ anh chốt).
