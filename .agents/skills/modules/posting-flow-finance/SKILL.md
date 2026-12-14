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
- V1: `INVOICE_AUTOPOST_ENABLED=false` chặn autopost hóa đơn V1 tạo bút toán mới, AI vẫn phân loại.
