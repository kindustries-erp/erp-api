# Walkthrough: KGara sync bắt phiếu header cũ, lịch 08:00–21:30 mỗi 30 phút, tắt tự sinh dự thu

Plane: Story KINDU-3607 (task KINDU-3608…3620, phát sinh KINDU-3623). Module `garage-kgara-sync`.

## Code
- erp-api `996eb3b5`: `isDetailStale` đọc header từ `raw_data` (snapshot lưu `headerTienCoThue`; chưa có snapshot hoặc snapshot cũ thì dùng công thức `HEADER_STALE`); helper lịch `kgara-sync-schedule.helper.ts`; scheduler 08:00–21:30 VN mỗi 30 phút, lượt thường 3 tháng, mốc 21:30 quét sâu 6 tháng; `AUTO_CREATE_EXPECTED_RECEIPT = false` (code tạo dự thu giữ dưới `@deprecated`).
- erp-api `ae008743`: lượt thường truyền `{ exactRange: true }` (không có thì `syncCasesForBranch` lùi `from` về ngày 1 của 2 tháng trước).
- Tài liệu: SKILL `garage-cases`, runbook erp-web `61186b4c` (lỗi #22), AFFiNE `[ERP] Garage KGara` (dòng lịch đồng bộ).

## QC
- Spec đổi: snapshot 11, helper lịch 28, scheduler 23, dự thu 11 PASS; test liên quan scheduler 33/33; tsc, eslint sạch; CI `erp-master` xanh cả 2 commit.

## Production (`erp_greenway_production`)
- Backup: `/opt/backups/erp-infra/erp_greenway_production/2026-12-07/erp_greenway_production-163814.dump` (host dev). Giá trị cũ: `backups/20261207-before-stale-fix-10-cases-erp_greenway_production.jsonl`, mốc phiếu: `backups/20261207-baseline-before-deploy-erp_greenway_production.txt` (gitignored).
- Deploy 2026-12-07 23:43 VN: `erp-greenway-production` = `f146210a` (anh duyệt kéo cả 10 commit, gồm Zalo OA `a15c0e8d` với 5 migration; 3 chiến dịch `enabled=false`, chưa có `ZALO_*`). Container healthy đúng tag.
- Kiểm 2026-12-08 (chỉ đọc):
  - Lượt chạy 08:00, 08:30, 09:00; list gọi KGara `from=2026-09-08, to=2026-12-08` (đúng 3 tháng). Lượt 08:00 kể cả chi tiết xong khoảng 08:13.
  - 8 phiếu lệch còn hiệu lực đều được tải lại và khớp KGara: `GR-PDV2610-0042` 14.910.000 → 31.330.800, `GR-PDV2611-0008-Copy1` 10.692.000 → 7.614.000. Hai phiếu khác trong file giá trị cũ (`GR-PDV2610-0059`, `GR-PDV2611-0020`) đã bị xóa ở KGara (`external_deleted_at`), không tính là còn hiệu lực. `GR-PDV2612-0002` đổi tiền ở KGara lúc 09:04, tải lại lúc 09:09. Còn hiệu lực có `HEADER_STALE`: **0**.
  - `fix-garage-commission.sh .env.greenway-production verify`: MISMATCH 0, UNEXPLAINED 0, VERIFY PASS. `source-check`: SOURCE 0 (806 phiếu, 5.799 dòng).
  - Dự thu: 0 phiếu `is_auto_expected` tạo sau deploy (V1 và V2). Phiếu tự sinh đang mở vẫn 300; tổng 2.482.562.637 → 2.495.905.437 (+13.342.800 = +16.420.800 − 3.078.000, cập nhật số tiền của 2 phiếu hoàn thành ở trên).

## Còn theo dõi
- Chưa có phiếu nào chuyển Hoàn tất sau deploy, nên chưa thấy thực tế việc "không tạo dự thu mới" và "hoa hồng tự sinh vẫn tạo" (unit spec đã phủ). Kiểm lại khi có phiếu hoàn tất.
- Chưa theo dõi đủ 1 ngày (lượt quét sâu 21:30 đầu tiên là 2026-12-08).
- Đã xử lý 2026-12-08 (KINDU-3693, erp-api `ac5872e0`): 4 phiếu chi tiết rỗng bị tải lại mọi lượt. `needsDetailSync` chỉ tải lại phiếu rỗng đã có snapshot khi `isDetailStale`. Staging `394ae69b` (chạy thử chỉ đọc: 12 → 7 phiếu), production `5221ae28` (backup `erp_greenway_production-030250.dump`). Lượt đầu sau deploy: "0 cases need detail sync" ở MAIN và OJ (trước đó 1 và 3), không có lượt gọi `/detail/`.
- Sổ nợ của 2 phiếu hoàn thành đã đổi theo tiền mới (verify PASS): báo kế toán.
