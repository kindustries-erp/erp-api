# Tắt cron đồng bộ KGara tự động (erp-api)

Track: N/A
Structure: N/A (sửa nhỏ)
Consistency Check: đạt
Plane: KINDU-4986 (task 4987–4990), liên quan KINDU-3607

## Spec
- AC-1: không đặt `KGARA_AUTO_SYNC_ENABLED=true` thì không có lượt đồng bộ tự động.
- AC-2: đồng bộ tay (V1, V2) không đổi.
- Ngoài phạm vi: sync nhánh downstream, gắn drawer đồng bộ mọi chi nhánh vào V2, sửa trang hướng dẫn trên web.

## Task
- [x] 2.2.1 Scheduler đọc cờ (KINDU-4987) - `bunx tsc --noEmit`
- [x] 2.2.2 Spec + `.env.example` (KINDU-4988) - `bunx jest src/kgara-api-core/kgara-sync.scheduler.spec.ts`
- [x] 3.2.1 Skill `garage-cases`, AFFiNE (KINDU-4989)
- [x] 3.1.1 Commit 64136a7c, push `erp-master`, CI xanh (run 49975302862) (KINDU-4990)
