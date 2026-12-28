# Gắn, gỡ sao kê trong drawer phiếu thu chi garage V2

Plane: KINDU-6514 (6515 API, 6516 web, 6517 QC, 6518 skill và audit). Duyệt 2026-12-27.
Demo: `erp-web/e2e/.artifacts/plan-garage-voucher-statement-link/index.html` (ngoài git).

## Kết quả cần đạt
- Drawer phiếu hiện dòng sao kê hoặc sổ quỹ đang gắn; gắn hoặc gỡ được ngay tại đó.
- Gợi ý "Khớp tốt": cùng chiều, phần còn lại bằng số tiền phiếu, lệch tối đa 3 ngày, đúng nguồn (tiền mặt thì sổ quỹ,
  chuyển khoản thì sao kê). Người dùng luôn tự xác nhận.

## Quyết định
- Gắn, gỡ cần `GARAGE_CASHFLOW:UPDATE` và quyền xem nguồn của dòng (`BANK_STATEMENTS` hoặc `CASH_STATEMENTS`).
- Chỉ V2. Không đọc hay ghi liên kết V1, không sửa code V1, không migration.
- Một phiếu gắn một dòng. Không tự khớp hàng loạt.
- Phiếu chi theo đơn mua: gắn thì bút toán của phiếu rút, dòng tiền hạch toán. Màn hình báo trước.

## Hợp đồng API (`api/v2/cashflow-garage/vouchers/:id`)
- `GET management-link` (READ): `{ linked, line, sources, suggestionCount, affectsPosting }`. Thiếu quyền nguồn thì `line` null.
- `GET management-candidates?search&page&pageSize` (UPDATE + quyền nguồn): `{ items, pagination }`.
- `POST`/`DELETE management-link` giữ nguyên hợp đồng, thêm kiểm quyền nguồn (403).

## Task
- [x] 1.1.1 API và spec
- [x] 2.1.1 Mục trong drawer, hộp chọn dòng, VI/EN, mobile, test
- [x] 3.1.1 Smoke `garage-voucher-statement-link`, E2E và trang hướng dẫn trên `erp_demo`
- [x] 3.1.2 Skill, sync-agents, audit

## Phát sinh
- Gỡ sao kê khỏi phiếu chi theo đơn mua: bút toán chờ duyệt trước đây bị "từ chối" nên không dựng lại. Sửa ở `posting-flow.service.ts` (`REVIVABLE_SOURCES`), cùng cách với phiếu dịch vụ.
