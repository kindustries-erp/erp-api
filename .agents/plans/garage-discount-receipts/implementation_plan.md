# Gỡ chiết khấu bị ghi thành tiền thu, gắn lại sao kê GR-PDV2607-0014

Track: T1 | Branch: `erp-master` | DB: `erp_greenway_production` | Plane: KINDU-3816 (3817–3822) | Tiền lệ: KINDU-3522, KINDU-3783

## Dữ liệu
- Hủy: PT/DT của 2607-0017 (1.312.010), 2607-0032 (2.635.000), 2607-0059 (397.500).
- Giảm: 2607-0014 1.691.250→1.080.000; 2607-0022 585.000→80.000; 2607-0042 795.000→120.000; 2609-0051 3.784.920→2.914.920.
- Tổng gỡ: 7.005.760 (bản trình ban đầu ghi nhầm 6.995.760).
- 0014: phiếu thu BH `MIG-20260728-5CC577` và HĐ 1215 chuyển từ sao kê `0831ZLPm-8AvwlcDJl` sang `FT26204A02003348`; script đổi cả ngày phiếu theo ngày sao kê.

## Acceptance
- AC-1: thu = phải thu, nợ 0 ở V1 và V2. AC-2: không còn phân bổ cho phần đã gỡ. AC-3: sao kê 0014 đúng dòng.

## Cách làm
`scripts/fix-garage-discount-receipts.ts` (dry-run rollback mặc định; không dùng `updateVoucher`). Backup: `backups/garage-debts-cleanup/tables-pre-discount-20261208-2252.dump`.

## Để sau
4.194.920 còn ghi đã thu nhưng chưa có sao kê; GR-PDV2608-0035 chưa đụng.

## Session Checkpoint
- Xong tất cả (ghi thật 2026-12-08; đối soát MISMATCH 0, UNEXPLAINED 0). Hoàn tác: `backups/garage-debts-cleanup/revert-discount-1796745735361.json`.
