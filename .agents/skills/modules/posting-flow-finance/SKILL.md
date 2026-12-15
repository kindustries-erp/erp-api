---
name: posting-flow-finance
description: Điều phối hạch toán V2 - adapter hóa đơn và dòng tiền, sync, duyệt, từ chối, hủy. API /api/v2/posting-flow-finance trên v2/core/posting-flow-core.
---

# Điều phối hạch toán (API)

- Lõi `src/v2/core/posting-flow-core/`: hợp đồng, engine thuần, `AbstractPostingFlowService`. Không có bảng.
- Module `src/v2/modules/posting-flow-finance/`: adapter nguồn và controller.
- `POST sync {sourceType: INVOICE|CASHFLOW, dateFrom, dateTo, ids?}`: idempotent, tối đa 500 chứng từ.
- `POST approve {ids, acceptStale?}` trả kết quả từng dòng; `POST reject/:id`, `POST cancel/:id` (cancel dùng quyền approve).
- Nguồn đổi: bút toán chờ duyệt chưa sửa tay thì dựng lại; đã sửa tay hoặc đã ghi sổ thì chỉ đánh dấu `isStale`.
- Thiếu quy tắc vẫn tạo bút toán bằng tài khoản tạm `T000x`; còn tài khoản tạm thì không duyệt được.
- Thêm nguồn mới (kho): viết adapter theo hợp đồng nguồn, đăng ký vào service, không đổi engine.
- Tự hạch toán sau này: gọi `sync` từ sự kiện sau commit hoặc job.
- `refresh(scope, ids)`: dựng lại bút toán chờ duyệt khi chứng từ đổi phân loại, chiều hoặc số tiền; không tạo mới, lỗi không làm hỏng lệnh lưu.
- Sổ cũ `erp_journal_entries` không nhận thêm hay sửa bút toán (chốt 2026-12-14); chỉ xem và gỡ. Bút toán mới nằm ở sổ V2 (`posting-flow-finance`). Cửa ghi cũ trả 409 qua `accounting-core/helpers/legacy-posting.helper.ts`; `legacy-posting-boundary.spec.ts` chặn code ghi lại.
- Dòng tiền: `settlements` (hóa đơn đã cấn của dòng) đọc từ sổ cấn trừ V2 `finance_netoff_allocations`, mỗi cặp dòng tiền ↔ hóa đơn một dòng (`CashflowPostingSourceAdapter`). Không đọc bảng cấn trừ V1.
