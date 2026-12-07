# Đồng bộ KGara: bắt phiếu có header cũ + lịch 08:00–21:30 mỗi 30 phút, cửa sổ 3 tháng + tắt tự sinh dự thu (erp-api)

Track: N/A (sửa module V1 `kgara-api-core` đang được giữ làm cầu sync, không migrate)
Structure: N/A (sửa 1 util, 1 scheduler, thêm 1 helper nhỏ; không file nào vượt ngưỡng sau khi sửa; không chạm `sync-case.service.ts` 1234 dòng)
Consistency Check: đạt (mỗi AC có task + verification; Open Questions đã chốt qua câu hỏi 2026-12-07)
Plane: KINDU-3607 (Story). Task 2.1.1→4.1.3 = KINDU-3608…3620; task phát sinh 2.3.3 = KINDU-3623. Module `garage-kgara-sync`, cycle `Cycle 2026-W50 (07/12–11/12)`.
Bản chốt sau `OK`: `erp/erp-api/.agents/plans/kgara-sync-stale-detail-schedule/implementation_plan.md`

## Context

`/erp-review` ngày 2026-12-07 trên `erp_greenway_production` (chỉ đọc):
- V1 ↔ V2 khớp: 806/806 phiếu, sổ nợ `MISMATCH 0`, `source-check` `SOURCE 0`.
- Nhưng 8 phiếu còn hiệu lực bị `HEADER_STALE` (sau backfill 02/12 là 0). Hai phiếu đã hoàn thành lệch tiền thật so với KGara: `GR-PDV2610-0042` thiếu 16.420.800, `GR-PDV2611-0008-Copy1` thừa 3.078.000. V1 và V2 cùng sai nên `verify` không bắt được.
- Nguyên nhân: sync danh sách không có `TongTienThanhToan`/`TienChietKhau` nên `resolveStoredRevenue` giữ cột `tien_co_thue` cũ, còn `raw_data.TienCoThue` nhận số mới. `isDetailStale` (`src/kgara-api-core/utils/kgara-detail-snapshot.util.ts`) so snapshot với **cột**, nên không thấy thay đổi; phiếu không có snapshot thì luôn coi là "không cũ". Sync chi tiết theo lô chỉ chọn `NO_DETAIL` và `isDetailStale`, nên chi tiết các phiếu này không bao giờ được tải lại.

Anh muốn thêm:
- Lượt thường quét **3 tháng gần nhất tính từ lúc chạy**.
- Chạy từ **08:00 đến 21:30** giờ VN (UTC+7), **mỗi 30 phút**.
- Giữ lượt quét sâu 6 tháng ở lượt cuối ngày.
- Có bước deploy production, cần duyệt riêng.
- **Tắt cơ chế tự tạo phiếu dự thu** (V1 `GarageCaseForecastService`): đánh dấu `@deprecated` hoặc comment, không xóa code. **Giữ dự chi** tự sinh, gồm phiếu chi `PENDING` của `garage-pnl-commission.handler.ts` và `garage-pnl.service.ts`.
  - Anh chốt: chỉ chặn tạo mới. 300 phiếu dự thu tự sinh đang mở trên production (2.482.562.637) vẫn được cập nhật số tiền và tự hủy như cũ.
  - Giữ việc người dùng tự tạo phiếu thu "Dự thu" bằng tay ở V2.

## 🔎 Tiền lệ trên Plane
- Không có việc trùng. Liên quan: KINDU-2318 (`[cases-garage-v2-tab-cases] 2.4.1 Port và route đồng bộ KGara V2`) và KINDU-1615 (`[garage-cases] 2.2.3 Sync chi tiết phiếu không reset giá vốn`), đều là việc khác. Quyết định: tạo mới, ghi liên kết tới KINDU-1615.

## 📝 Spec
- **Mục tiêu**: phiếu đổi tiền ở KGara phải được tải lại chi tiết ở lượt sync kế tiếp; lịch sync KGara theo yêu cầu mới; không đổi lịch cron hóa đơn.
- **Phạm vi**: `kgara-detail-snapshot.util.ts`, `kgara-sync.scheduler.ts`, helper lịch mới cho KGara, `garage-case-forecast.service.ts` (tắt tự sinh dự thu), các spec tương ứng, Module Skill, deploy production và kiểm sau deploy.
- **Ngoài phạm vi (bổ sung)**:
  - Hủy hoặc xóa 300 phiếu dự thu đang mở.
  - Dự chi tự sinh.
  - Phiếu "Dự thu" tạo tay ở V2.
  - Thẻ "Dự thu trong kỳ" trên dashboard: vẫn đọc phiếu `EXPECTED` còn lại, số sẽ giảm dần.
- **Ngoài phạm vi**:
  - Cron hóa đơn GDT/Sinvoice: vẫn dùng `SYNC_HOURS`/`SYNC_MINUTE` trong `cron.util.ts`, không sửa.
  - Đồng bộ tay (drawer, bulk sync).
  - Sửa `resolveStoredRevenue`.
  - Cảnh báo chủ động khi chiếu V2 lỗi.
  - Thêm bước `HEADER_STALE` vào `verify` (có thể làm thành task sau).
- **Tiêu chí chấp nhận**:
  - `AC-1`: `isDetailStale` trả `true` khi `raw_data.TienCoThue` khác số lúc tải chi tiết (snapshot mới). Snapshot cũ hoặc chưa có snapshot thì trả `true` khi header lệch (`TongTienThanhToan ≠ TienCoThue − TienChietKhau`, có chi tiết). Không đổi thì `false`.
  - `AC-2`: tải chi tiết xong thì snapshot lưu `headerTienCoThue`. Phiếu lệch sẵn ở KGara không bị tải lại ở mọi lượt (không lặp vô hạn).
  - `AC-3`: lịch KGara có các mốc 08:00, 08:30, …, 21:30 giờ VN (28 lượt). Ngoài khung thì không chạy. Mỗi mốc chạy đúng 1 lần; lượt đang chạy thì mốc trùng bị bỏ qua.
  - `AC-4`: lượt thường quét `recentMonthsRange(hôm nay VN, 3)`, ví dụ 2026-12-08 → `2026-09-08..2026-12-08`, có watermark như cũ.
  - `AC-5`: quét sâu 6 tháng chỉ chạy ở mốc 21:30, không chạy ở 21:00.
  - `AC-6`: lịch cron hóa đơn (`erp-invoices-cron.service`, `sinvoice-cron.service`) không đổi.
  - `AC-8`: phiếu chuyển sang Hoàn tất, phiếu tự sinh cũ đã thành Đã thu, hoặc phiếu dự thu tự sinh đang `CANCELLED`: hệ thống **không** tạo mới và **không** mở lại dự thu (đều chỉ ghi log). Phiếu dự thu tự sinh đang `EXPECTED` vẫn được cập nhật số tiền và ngày; còn phải thu = 0 hoặc phiếu rời Hoàn tất thì vẫn tự hủy. Code tạo phiếu được giữ, đánh dấu `@deprecated`.
  - `AC-9`: dự chi tự sinh (hoa hồng, P&L) và phiếu thu "Dự thu" tạo tay ở V2 không đổi.
  - `AC-7`: trên production, sau lượt sync đầu tiên kể từ deploy: 0 phiếu còn hiệu lực có `HEADER_STALE`, `verify` ra `VERIFY PASS` (hoặc chỉ còn lệch đã giải thích được), `source-check` ra `SOURCE 0`. Tiền 2 phiếu hoàn thành khớp KGara.

| AC | Task | Verification |
| :--- | :--- | :--- |
| `AC-1`, `AC-2` | 2.1.1, 2.1.2 | `bunx jest src/kgara-api-core/utils/kgara-detail-snapshot.util.spec.ts` |
| `AC-3` | 2.2.1, 2.2.2 | `bunx jest src/kgara-api-core/helpers/kgara-sync-schedule.helper.spec.ts` |
| `AC-4`, `AC-5` | 2.3.1, 2.3.2 | `bunx jest src/kgara-api-core/kgara-sync.scheduler.spec.ts` |
| `AC-6` | 2.2.1, 3.1.1 | `bunx jest src/common/utils/cron.util.spec.ts src/erp-invoices-core/erp-invoices-cron.service.spec.ts` (không đổi, vẫn PASS) |
| `AC-8` | 2.4.1, 2.4.2 | `bunx jest src/kgara-api-core/services/garage-case-forecast.service.spec.ts` |
| `AC-9` | 3.1.1, 4.1.3 | `bunx jest --findRelatedTests src/kgara-api-core/services/garage-case-forecast.service.ts` (spec hub/lifecycle/commission PASS) + SQL production |
| `AC-7` | 4.1.1–4.1.3 | SQL chỉ đọc + `fix-garage-commission.sh … verify` / `source-check` |

## ⚠️ User Review Required
- **Tăng tải KGara:** từ 13 lên 28 lượt/ngày. Lượt thường hiện mất khoảng 15 phút (đo 07/12), vẫn dưới 30 phút; lượt chồng nhau bị chặn bằng `isRunning` và `tryLock`.
- **Cửa sổ lượt thường đổi** từ "ngày 1 của tháng cách đây 2 tháng → hôm nay" sang "đúng ngày này 3 tháng trước → hôm nay". Cửa sổ mới luôn ≥ 3 tháng, còn cửa sổ cũ dao động 2–3 tháng.
- **Lượt đầu sau deploy** sẽ tải lại chi tiết đúng 8 phiếu (đo production: 2 phiếu không snapshot + 6 phiếu có snapshot, trong 6 tháng). Việc ghi do sync tự chạy, giống bước 5 của runbook.
- **Deploy production** (Phase 4) cần anh `OK` riêng tại thời điểm làm.
- **Dự thu sau deploy:** phiếu hoàn tất mới không còn phiếu dự thu. Thẻ và cột "Dự thu" (dashboard, bảng kê, Excel) chỉ còn phản ánh phiếu cũ đang mở và phiếu tạo tay. Phiếu dự thu tự sinh đã hủy sẽ không được mở lại khi phiếu dịch vụ hoàn tất lần nữa. Nên báo kế toán trước khi deploy.

## ❓ Open Questions
- [x] Giờ kết thúc: 21:30 (anh chốt).
- [x] Quét sâu: giữ 6 tháng ở lượt cuối (anh chốt).
- [x] Production: có, duyệt riêng (anh chốt).
- [x] Dự thu đang mở: chỉ chặn tạo mới, phiếu cũ vẫn cập nhật và tự hủy (anh chốt).
- [x] Dự thu tạo tay ở V2: giữ (anh chốt).

## 🏛️ Thiết kế kỹ thuật

```mermaid
flowchart LR
  T["Heartbeat 30s + @Cron 0 0,30 8-21 * * * (VN)"] --> W{"Trong khung 08:00–21:59 VN,<br/>mốc 30' chưa chạy?"}
  W -- không --> X[bỏ qua]
  W -- có --> L{"Mốc 21:30?"}
  L -- có --> D["Quét sâu 6 tháng, tách tháng, exactRange"]
  L -- không --> N["List 3 tháng gần nhất + watermark"]
  D --> G[syncGpAndDetails]
  N --> G
  G --> B["syncCaseDetailsBatch: NO_DETAIL hoặc isDetailStale"]
  B --> S["syncCaseDetail → lưu __detailSnapshot (có headerTienCoThue)"]
  S --> P["projectCaseToV2 → cases_garage"]
```

### 1. Phát hiện phiếu cũ (`src/kgara-api-core/utils/kgara-detail-snapshot.util.ts`)
- `KgaraDetailSnapshot` thêm `headerTienCoThue?: number`.
- `SnapshotSource` thêm `rawData?: any`. `buildDetailSnapshot` ghi thêm `headerTienCoThue = Number(rawData?.TienCoThue ?? 0) || 0`. Hàm này đã được gọi với `gwCase` có `rawData` vừa ghép chi tiết (`sync-case.service.ts:970`), nên service không cần sửa.
- `isDetailStale(c)`:
  1. Có snapshot và có `headerTienCoThue`: cũ khi `tinhTrang`, `tienCoThue` (cột) hoặc `ngayHoanThanh` đổi như hiện tại, **hoặc** `Number(raw.TienCoThue) ≠ snap.headerTienCoThue`.
  2. Không có snapshot, hoặc snapshot cũ thiếu `headerTienCoThue`: cũ khi các điều kiện cũ (nếu có snapshot) đúng, **hoặc** `headerOutOfSync(raw)`. Đây là cùng công thức với `HEADER_STALE` của V2 (`case-warnings.rules.ts:63-73`): có mảng chi tiết và `TongTienThanhToan ≠ TienCoThue − TienChietKhau`. Viết hàm thuần nhỏ trong util V1, không import rule V2, để giữ chiều phụ thuộc V1 → V2 như hiện tại.
- **Chống lặp vô hạn:** sau khi tải lại, snapshot có `headerTienCoThue`, nên nhánh 2 không còn áp dụng. Phiếu KGara lệch sẵn (như `GN-PDV2611-0019`) chỉ bị tải lại 1 lần.

### 2. Lịch KGara riêng (`[NEW] src/kgara-api-core/helpers/kgara-sync-schedule.helper.ts`)
- Hằng số: `KGARA_SYNC_START = { hour: 8, minute: 0 }`, `KGARA_SYNC_LAST = { hour: 21, minute: 30 }`, `KGARA_SYNC_INTERVAL_MIN = 30`, `KGARA_WINDOW_MONTHS = 3`.
- Hàm thuần, dùng `getVnDateTimeParts` của `src/common/utils/cron.util.ts`:
  - `isWithinKgaraSyncWindow(date)`: 08:00 ≤ giờ VN ≤ 21:59.
  - `getKgaraSlot(date)`: trả `{ key: 'YYYY-MM-DD_HHMM', label }`, phút làm tròn xuống 00 hoặc 30. Mốc 21:30 phủ tới 21:59.
  - `getNextKgaraSlot(date)`: cho log lúc khởi động. Qua 21:30 thì mốc tiếp là 08:00 hôm sau.
  - `isLastKgaraSlot(date)`: mốc hiện tại là 21:30.
  - `kgaraWindowRange(date)`: bằng `recentMonthsRange(ngày VN, KGARA_WINDOW_MONTHS)`, tái dùng từ `sync-range-chunks.helper.ts`.
- `cron.util.ts` giữ nguyên, vì hóa đơn vẫn dùng `SYNC_HOURS` (AC-6).

### 3. Scheduler (`src/kgara-api-core/kgara-sync.scheduler.ts`, 431 dòng)
- `@Cron('0 0,30 8-21 * * *', { timeZone: 'Asia/Ho_Chi_Minh' })` làm lớp dự phòng; heartbeat 30s vẫn là đường chính. Cả hai cùng dùng `getKgaraSlot().key` để chạy mỗi mốc 1 lần.
- Bỏ `firstDayTwoMonthsAgo`, vốn dùng giờ máy chủ. Thay bằng `kgaraWindowRange(now)` theo giờ VN.
- `isLastSlotOfDay` chuyển sang `isLastKgaraSlot(now)` (mốc 21:30, AC-5). Giữ tên method `protected` để spec cũ vẫn gọi được.
- Bỏ import `SYNC_HOURS`, `isWithinSyncWindow`, `getSyncSlotKey`, `getNextSyncSlot` khỏi scheduler.

### 4. Tắt tự sinh dự thu (`src/kgara-api-core/services/garage-case-forecast.service.ts`, khoảng 200 dòng)
- Hiện có 3 đường gọi: `GarageCaseLifecycleHandler.handleCaseTransition` và `handleReceiptChanged` (qua `GarageHubService`), cùng nhánh dự phòng `caseForecaster` trong `sync-case.service.ts:477,986`. Cả 3 đều đi vào `syncCaseForecast` → `upsertExpectedReceipt`. Vì vậy chỉ cần sửa trong service này; không đụng handler hay `sync-case.service.ts`.
- Thêm hằng `AUTO_CREATE_EXPECTED_RECEIPT = false` kèm comment lý do (anh chốt 2026-12-07) và cách bật lại.
- Tách đoạn tạo phiếu (`voucherRepo.create(... 'Dự thu hoàn tất phiếu dịch vụ' ...)`) và `generateVoucherCode` thành `private createExpectedReceipt()`, đánh dấu `/** @deprecated Tắt tự sinh dự thu từ 2026-12-07; giữ code, không xóa. */`. Chỉ gọi hàm này khi cờ bật.
- Phiếu tự sinh đang `CANCELLED` thì không mở lại khi cờ tắt, vì mở lại cũng là tạo dự thu. Truy vấn `existing` chỉ lấy `EXPECTED` khi cờ tắt.
- Giữ nguyên: cập nhật số tiền và ngày cho phiếu `EXPECTED`, hủy khi còn phải thu = 0, `cancelExpectedReceipt` khi phiếu rời Hoàn tất.
- Không đổi kiểu trả về và `actionTaken` của handler (chỉ dùng cho log). Không đổi `planForecastChange` hay `backfill-discount-case-receivables.ts`.

### Bảo mật và đồng thời
- Không có endpoint, DTO hay RBAC mới. Chồng lượt đã có `isRunning` và `bulkSyncService.tryLock()`, giữ nguyên.
- Không đổi schema, không có migration. `__detailSnapshot` nằm trong `raw_data` (jsonb), nên thêm key mà không cần migrate.

### Rollback
- Revert commit trên `erp-master` rồi sync lại `erp-greenway-production`. Dữ liệu chi tiết đã tải lại là số đúng từ KGara nên không cần hoàn tác.
- Trước khi sync production: backup bằng `liouni-db`, và lưu giá trị cũ của 8 phiếu (header, tiền, dòng) vào `erp-api/backups/` để đối chiếu.

## 📋 Task Breakdown 3 Cấp & DoD

### Phase 1 — Database
- Không có (không đổi schema).

### Phase 2 — API Backend

- [ ] **Task 2.1.1: Snapshot lưu `headerTienCoThue` và `isDetailStale` đọc header từ raw**
  - **Phân hệ**: `API` | **Ưu tiên**: `P0`
  - **Files**: `[MODIFY]` `erp/erp-api/src/kgara-api-core/utils/kgara-detail-snapshot.util.ts`
  - **DoD**: đúng thiết kế mục 1; hàm thuần; sửa comment đầu file cho khớp.
  - **Verification**: `bunx jest src/kgara-api-core/utils/kgara-detail-snapshot.util.spec.ts`
- [ ] **Task 2.1.2: Spec snapshot**
  - **Files**: `[MODIFY]` `erp/erp-api/src/kgara-api-core/utils/kgara-detail-snapshot.util.spec.ts`
  - **DoD**: sửa case "chưa có snapshot không bị coi là cũ" thành hai case: header khớp thì không cũ, header lệch thì cũ. Thêm các case:
    - Snapshot mới có `raw.TienCoThue` đổi thì cũ.
    - Snapshot mới mà phiếu KGara lệch sẵn thì **không** cũ (chống lặp).
    - Snapshot cũ thiếu `headerTienCoThue` và header lệch thì cũ.
    - Phiếu chưa có mảng chi tiết thì không bị bắt theo nhánh header.
    - Dữ liệu mẫu theo `GR-PDV2610-0042` và `GN-PDV2612-0008`.
  - **Verification**: như 2.1.1.
- [ ] **Task 2.2.1: Helper lịch KGara**
  - **Files**: `[NEW]` `erp/erp-api/src/kgara-api-core/helpers/kgara-sync-schedule.helper.ts`
  - **DoD**: hằng số và 5 hàm ở mục 2; không sửa `cron.util.ts`.
  - **Verification**: `bunx jest src/kgara-api-core/helpers/kgara-sync-schedule.helper.spec.ts`
- [ ] **Task 2.2.2: Spec helper lịch**
  - **Files**: `[NEW]` `erp/erp-api/src/kgara-api-core/helpers/kgara-sync-schedule.helper.spec.ts`
  - **DoD**: kiểm các mốc theo giờ VN, dựng từ thời điểm UTC:
    - 07:59 ngoài khung; 08:00 trong khung, mốc `0800`.
    - 08:29 vẫn mốc `0800`; 08:30 sang mốc `0830`.
    - 21:30 và 21:59 là mốc `2130` và là mốc cuối; 21:00 không phải mốc cuối; 22:00 ngoài khung.
    - Mốc kế tiếp sau 21:30 là 08:00 hôm sau.
    - Đủ 28 mốc/ngày.
    - Cửa sổ 3 tháng từ 2026-12-08 là `2026-09-08..2026-12-08`; từ 2026-05-31 là `2026-02-28..`.
    - Lúc 23:30 UTC ngày 07/12 thì ngày VN là 08/12.
  - **Verification**: như 2.2.1.
- [ ] **Task 2.3.1: Scheduler dùng lịch và cửa sổ mới**
  - **Files**: `[MODIFY]` `erp/erp-api/src/kgara-api-core/kgara-sync.scheduler.ts`
  - **DoD**: đúng mục 3; file không vượt 500 dòng; log ghi khoảng `from..to` thực tế.
  - **Verification**: `bunx jest src/kgara-api-core/kgara-sync.scheduler.spec.ts`
- [ ] **Task 2.3.2: Spec scheduler**
  - **Files**: `[MODIFY]` `erp/erp-api/src/kgara-api-core/kgara-sync.scheduler.spec.ts`
  - **DoD**:
    - Lượt thường gọi `syncCasesForBranch` với khoảng 3 tháng và watermark.
    - Mốc 21:30 quét sâu 7 đoạn tháng; mốc 21:00 chạy lượt thường.
    - Hai lần trigger trong cùng một mốc chỉ chạy một lần.
    - Sửa case `isLastSlotOfDay` cũ (21h/17h) theo mốc 21:30.
  - **Verification**: như 2.3.1.

- [x] **Task 2.3.3 (phát sinh, KINDU-3623): Lượt thường gọi KGara đúng 3 tháng**
  - **Files**: `[MODIFY]` `erp/erp-api/src/kgara-api-core/kgara-sync.scheduler.ts`, `kgara-sync.scheduler.spec.ts`
  - **DoD**: `syncBranchWindow` truyền `{ exactRange: true }` (vẫn có watermark); không có cờ này `syncCasesForBranch` lùi `from` về ngày 1 của 2 tháng trước.
  - **Verification**: `bunx jest src/kgara-api-core/kgara-sync.scheduler.spec.ts` (23 PASS).

- [ ] **Task 2.4.1: Tắt tự sinh dự thu, giữ code dưới `@deprecated`**
  - **Phân hệ**: `API` | **Ưu tiên**: `P0`
  - **Files**: `[MODIFY]` `erp/erp-api/src/kgara-api-core/services/garage-case-forecast.service.ts`
  - **DoD**: đúng thiết kế mục 4; log rõ "bỏ qua tạo dự thu (đã tắt)"; không đổi chữ ký public.
  - **Verification**: `bunx jest src/kgara-api-core/services/garage-case-forecast.service.spec.ts`
- [ ] **Task 2.4.2: Spec dự thu**
  - **Files**: `[MODIFY]` `erp/erp-api/src/kgara-api-core/services/garage-case-forecast.service.spec.ts`
  - **DoD**: đổi các case đang kỳ vọng "tạo mới" và "mở lại CANCELLED" thành không gọi `create`/`save`. Giữ case cập nhật số tiền phiếu `EXPECTED`, hủy khi còn phải thu = 0, hủy khi rời Hoàn tất. Thêm case: phiếu tự sinh đã Đã thu thì không tạo phiếu thứ hai.
  - **Verification**: như 2.4.1.

### Phase 3 — QC
- [ ] **Task 3.1.1: Kiểm hồi quy liên quan và Final Gate**
  - **DoD**:
    - `bunx jest src/common/utils/cron.util.spec.ts src/erp-invoices-core/erp-invoices-cron.service.spec.ts src/kgara-api-core/helpers/sync-range-chunks.helper.spec.ts` PASS, không sửa (AC-6).
    - `bunx jest --findRelatedTests src/kgara-api-core/services/garage-case-forecast.service.ts` PASS (spec của hub, lifecycle handler, sync-case; AC-9).
    - `bunx tsc --noEmit` PASS.
    - Commit trên `erp-master`, `git pull --rebase github-industries erp-master`, push; CI xanh trên commit cuối.
  - **Verification**: các lệnh trên + `gh run list --branch erp-master --limit 1`.
- [ ] **Task 3.2.1: Knowledge Sync**
  - **Files**: `[MODIFY]` `erp/erp-api/.agents/skills/modules/garage-cases/SKILL.md` (mục đồng bộ KGara); `erp/erp-web/.agents/plans/cases-garage-v2-tab-cases/production-backfill-runbook.md` (thêm lỗi #22: `HEADER_STALE` lọt do so cột); AFFiNE `[ERP] Garage KGara` (lịch mới) nếu có mục lịch sync.
  - **DoD**: lịch, cửa sổ và quy tắc phát hiện phiếu cũ được ghi đúng; chạy `/sync-agents --check` không có DRIFT mới.
  - **Verification**: `bash ../.agents/scripts/sync-agents.sh --check`

### Phase 4 — Production (⛔ cần anh OK riêng trước 4.1.2)
- [ ] **Task 4.1.1: Kiểm trước deploy (chỉ đọc)**
  - **DoD**:
    - `SELECT current_database()` ra `erp_greenway_production`.
    - Liệt kê migration chờ: `git diff --name-only <commit đang chạy> erp-master -- src/migrations` (lỗi #21 của runbook) và báo anh.
    - Lưu giá trị cũ của 8 phiếu `HEADER_STALE` (header, `tien_co_thue`, tổng V2, số dòng hạng mục) ra `erp-api/backups/20261208-before-stale-fix-8-cases-erp_greenway_production.jsonl`.
    - Backup bằng `liouni-db`.
- [ ] **Task 4.1.2: Deploy**
  - **DoD**: `../.agents/scripts/sync-branch.sh erp-greenway-production --push` (từ `erp-api`); CI xanh; `docker ps` xác nhận container đúng tag (CI có thể báo xanh sớm); log khởi động in mốc kế tiếp đúng giờ VN.
- [ ] **Task 4.1.3: Kiểm sau lượt sync đầu tiên (chỉ đọc)**
  - **DoD**:
    - `kgara_sync_runs` có lượt ở mốc :00/:30.
    - 8 phiếu có lượt gọi `/detail/` mới.
    - 0 phiếu còn hiệu lực có `HEADER_STALE`.
    - `GR-PDV2610-0042` và `GR-PDV2611-0008-Copy1` có tổng khớp `raw.TienCoThue − TienChietKhau`.
    - `fix-garage-commission.sh .env.greenway-production verify` ra `VERIFY PASS` và `source-check` ra `SOURCE 0`. Chênh lệch sổ nợ của 2 phiếu hoàn thành được báo kế toán.
    - Theo dõi 1 ngày: lượt thường dưới 30 phút, không có lượt nào bị bỏ vì chồng.
    - Dự thu: không có phiếu `DT-GARA-*` hoặc `is_auto_expected` nào có `created_at` sau giờ deploy. Số phiếu dự thu tự sinh `EXPECTED` chỉ giảm (mốc 300 / 2.482.562.637, đo 2026-12-07). Phiếu chi hoa hồng tự sinh (`is_auto_commission`) vẫn được tạo bình thường (AC-9).
  - **Verification**: SQL chỉ đọc (phiên `default_transaction_read_only=on`) + 2 lệnh `verify`/`source-check`.

## ⏸️ Session Checkpoint
- **Active Task**: `4.1.3` (KINDU-3620), chờ lượt sync 08:00 ngày 2026-12-08
- **Tiến độ chi tiết**:
  - Phase 2, 3 xong: erp-api `996eb3b5`, `ae008743` (CI xanh), erp-web `61186b4c` (runbook lỗi #22), AFFiNE `[ERP] Garage KGara` đã sửa lịch.
  - 4.1.1 xong (2026-12-07 23:38 VN): DB `erp_greenway_production`; số phiếu `HEADER_STALE` còn hiệu lực đã tăng từ 8 lên **10** (thêm GR-PDV2612-0001, GR-PDV2612-0007), đều có chi tiết, 6 phiếu có snapshot cũ thiếu `headerTienCoThue`. Giá trị cũ: `backups/20261207-before-stale-fix-10-cases-erp_greenway_production.jsonl`; mốc phiếu: `backups/20261207-baseline-before-deploy-erp_greenway_production.txt` (dự thu tự sinh mở 300 / 2.482.562.637, tạo gần nhất 2026-12-05 10:22 UTC; hoa hồng tự sinh 24, gần nhất 2026-12-02). Backup `/opt/backups/erp-infra/erp_greenway_production/2026-12-07/erp_greenway_production-163814.dump` (host dev).
  - 4.1.2 xong: anh duyệt deploy cả 10 commit (gồm Zalo OA `a15c0e8d`, 5 migration). `erp-greenway-production` = `f146210a`, CI xanh, container healthy đúng tag lúc 16:43 UTC; log: "Next slot: 08:00 ngày mai". Migration Zalo đã chạy; 3 chiến dịch `enabled=false`; quyền `garage_customer_care` chép theo `garage` (web chỉ admin thấy).
- **Hành động tiếp theo khi Resume**: sau 08:30 VN 2026-12-08 chạy kiểm 4.1.3 (chỉ đọc): `HEADER_STALE` = 0, tiền 2 phiếu hoàn thành khớp `raw.TienCoThue − TienChietKhau`, `fix-garage-commission.sh .env.greenway-production verify` + `source-check`, không có phiếu `is_auto_expected` tạo sau 2026-12-07 16:43 UTC, hoa hồng tự sinh vẫn tạo. Rồi Story KINDU-3607 → Done, viết walkthrough.
