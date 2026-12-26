# Đưa khách Garage cũ vào danh mục đối tác chung, ghép theo tài khoản + mã gốc

Track: N/A (V2). Structure: N/A (sửa helper và script). Demo: N/A (không đổi giao diện). Hướng dẫn: N/A.
Consistency Check: đạt. Plane: chưa tạo được (mất kết nối 2026-12-26), bổ sung sau. Nối tiếp KINDU-6175.

## Spec
- AC-1: một khách không có hai đối tác; `MAIN` và `OJ` trùng mã vẫn là hai đối tác.
- AC-2: phiếu cũ tra ra đúng đối tác theo tài khoản + mã khách.
- AC-3: mã khách, phiếu, số tiền, trạng thái bút toán giữ nguyên. Chạy lần hai không đổi gì.
- AC-4: trùng mã khác tên không tự ghép, có danh sách xem tay.

| AC | Task | Verification |
| :--- | :--- | :--- |
| AC-1, AC-2, AC-4 | 2.1.1, 2.2.1 | jest, test SQL trên DB thử, đối chiếu staging |
| AC-3 | 3.1.2, 3.3.1 | so số liệu trước và sau, chạy lại script |

## Task
- [x] 2.1.1 Script ghép khách theo tài khoản + mã gốc, danh sách xem tay
- [x] 2.1.2 Bước tạo đối tác từ hóa đơn trong script
- [x] 2.2.1 Lưu khách, lập phiếu, nhập file: ghi đúng khóa và luôn nối danh mục
- [x] 3.1.1 Test trên DB thử
- [x] 3.1.2 `erp_greenway_staging`: chạy thử, sao lưu, ghi, đối chiếu
- [x] 3.2.1 Skill module, note AFFiNE
- [x] 3.3.1 `erp_greenway_production`: chạy thử rồi ROLLBACK, sau đó ghi thật khi anh duyệt riêng.

Hoàn tác: khôi phục từ bản sao lưu liouni-db.

## ⏸️ Session Checkpoint (2026-12-26)
- Code đã push `erp-master` (`04a48f34`). Staging đã ghi: 343 lên 700 đối tác, 212/212 khách còn hiệu lực đã nối, 815/822 phiếu ra đối tác.
- Sao lưu staging: `/home/lio/db-backups/erp_greenway_staging/2026-12-26/erp_greenway_staging-072657-truoc-ghep-doi-tac.dump`.
- Production đã ghi 2026-12-26 (anh duyệt): nối 59, tạo 422 + 1 + 43 đối tác, 265/322 bút toán có đối tượng, 57 bút toán không có MST.
- Sao lưu production: `ops-01:/opt/backups/erp-infra/erp_greenway_production/2026-12-26/erp_greenway_production-073712.dump`.
- Còn lại: sync code xuống nhánh greenway khi anh yêu cầu; 57 bút toán không MST gán tay; bổ sung task Plane.
