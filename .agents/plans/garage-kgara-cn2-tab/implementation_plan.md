# Tách tab phiếu KGara CN2 (TK2) và bật lại đồng bộ riêng TK2

Track: T1 (module V2 `cases-garage` có sẵn). Structure: `/erp-ui-structure` + `/standardize-table` (web); API: N/A (thêm tham số lọc và cờ, không tách service).
Repo: `erp-api`, `erp-web`, cùng branch `erp-master`. Thứ tự: API → UI → QC (không có migration).
Tiền lệ Plane: KINDU-5634 (Story "Ẩn và ngắt đồng bộ từ KGara", 2026-12-20, Done). Plan này nới một phần quyết định đó cho TK2. Đề xuất: tạo Story mới, liên kết `relates_to` KINDU-5634, module `garage-kgara-sync`.
RequestFeedback: false (đã OK 2026-12-21)
Plane: KINDU-5733 (Story 7), KINDU-5734..5749. Module `garage-kgara-sync`, cycle 20/12–25/12. Liên kết KINDU-5634.
Tên tab: "KGara CN2". QC không gọi KGara thật.

## Context

- Tab `/cases-garage?tab=cases` đang trộn phiếu thường (TK1 `KGARA_MA_KHACH_HANG` = greenwayauto, `account_key='MAIN'`, mã GR-*) với phiếu sync từ TK2 (`KGARA_MA_KHACH_HANG_2` = greenwaycn2, `account_key='OJ'`, mã GN-*). API list không lọc theo tài khoản ([case-list-query.service.ts:240-243](erp-api/src/v2/modules/cases-garage/services/case-list-query.service.ts#L240-L243)), web không gửi tham số nào ([caseListParams.ts](erp-web/src/v2/modules/cases-garage/api/caseListParams.ts)). Tổng tiền cộng lẫn hai loại.
- Từ 2026-12-20 (KINDU-5634) mọi đồng bộ KGara bị khóa: `KGARA_API_ENABLED` tắt nên API trả 410, web có `KGARA_SYNC_UI_ENABLED=false`.
- Anh đã chốt:
  - tab mới chỉ chứa phiếu sync TK2 (`origin=KGARA_SYNC` và `account_key='OJ'`);
  - tab Phiếu dịch vụ loại các phiếu này ra;
  - chỉ bật đồng bộ TK2, TK1 vẫn khóa;
  - đồng bộ bấm tay trong tab mới, không có cron.

## 💡 Giải thích dễ hiểu

- **Hiện tại:** phiếu GN-PDV2612-0007 (xe CN2) và GR-PDV2612-0031 nằm chung tab Phiếu dịch vụ. Không có nút nào kéo dữ liệu mới từ KGara.
- **Sau khi làm:** thêm tab **"KGara CN2"** (`?tab=kgara-cn2`).
  - GN-PDV2612-0007 chỉ còn hiện ở tab mới; tab Phiếu dịch vụ chỉ còn GR-* và phiếu nhập tay (kể cả OJ-PDV*).
  - Trong tab mới có nút **"Đồng bộ KGara CN2"**. Nút mở drawer chọn kỳ (ví dụ 2026-12-01 → 2026-12-21), API chỉ gọi KGara bằng tài khoản greenwaycn2.
  - Nút "Đồng bộ lại" trên chi tiết phiếu chỉ hiện với phiếu GN-*.
  - Gọi đồng bộ với TK1 (phiếu GR-*) vẫn bị trả 410.

```
Hoạt động garage
[Tổng quan] [Tiếp nhận xe] [Phiếu dịch vụ] [KGara CN2] [Tiến độ xưởng]
                                             └ toolbar: Tìm… | Bộ lọc | [⟳ Đồng bộ KGara CN2] [Xuất Excel]
```

```mermaid
graph LR
  W1["Tab Phiếu dịch vụ"] -->|caseSource=REGULAR| L[GET api/v2/cases-garage]
  W2["Tab KGara CN2"] -->|caseSource=KGARA_OJ| L
  W2 -->|POST sync accountKeys=OJ| S[CaseSyncService]
  S --> G{"isKgaraAccountEnabled(acc)"}
  G -->|OJ bật| K[KgaraClient TK2]
  G -->|MAIN| X[410 Gone]
```

## Contract

- **Cờ API** (env): `KGARA_SYNC_ACCOUNTS=OJ`, danh sách tài khoản cách nhau bằng dấu phẩy.
  - `isKgaraApiEnabled(accountKey?)` trả true khi `KGARA_API_ENABLED=true` (bật hết như cũ), hoặc khi `accountKey` có trong `KGARA_SYNC_ACCOUNTS`.
  - Gọi không truyền account thì giữ hành vi cũ (global).
- **`GET api/v2/cases-garage`** (và `column-options`, export dùng cùng filter): thêm `caseSource?: 'REGULAR' | 'KGARA_OJ'`.
  - `KGARA_OJ`: `origin='KGARA_SYNC' AND account_key='OJ'`.
  - `REGULAR`: phủ định của điều kiện trên.
  - Bỏ trống: như hiện tại, giữ tương thích cho dashboard, báo cáo và màn khách hàng.
- **`POST api/v2/cases-garage/sync`**: thêm `accountKeys?: ('MAIN'|'OJ')[]`. Tài khoản nào chưa bật thì trả 410. Bulk sync chỉ chạy các tài khoản vừa có credentials vừa được bật.
- **`GET sync/status`**: thêm `enabledAccounts: string[]` để web biết có hiện nút hay không. API vẫn là nơi chặn thật.
- **`POST :id/sync`**: kiểm tra theo `accountKey` của phiếu.
- **Route V1** `kgara-sync.controller.ts`: giữ guard global, vẫn 410. Ngoài phạm vi.

## Task Breakdown

### Phase 2 — API (`erp-api`)

- [ ] **2.1.1 Cờ bật theo tài khoản**: P0
  - Files: [MODIFY] `src/kgara-api-core/helpers/kgara-availability.helper.ts` (+ spec)
  - Thêm `isKgaraAccountEnabled(acc)`, `assertKgaraAccountEnabled(acc)`, `enabledKgaraAccounts()`. `.env.example` thêm `# KGARA_SYNC_ACCOUNTS=OJ`.
  - DoD: `KGARA_SYNC_ACCOUNTS=OJ` thì OJ bật, MAIN tắt; `KGARA_API_ENABLED=true` thì bật cả hai.
  - Verify: `bunx jest src/kgara-api-core/helpers/kgara-availability`
- [ ] **2.1.2 Client và lookup theo tài khoản**: P0
  - Files: [MODIFY] `src/kgara-api-core/kgara-client.service.ts`, `services/kgara-case-lookup.service.ts` (+ spec)
  - `request()` gọi `assertKgaraAccountEnabled(accountKey)`. Lookup chi tiết và giá vốn dùng `accountKey` của phiếu.
  - DoD: request MAIN ném 410 và không lấy token; request OJ đi qua.
  - Verify: `bunx jest kgara-client.service kgara-case-lookup.service`
- [ ] **2.1.3 Bulk sync lọc tài khoản**: P0
  - Files: [MODIFY] `src/kgara-api-core/services/kgara-bulk-sync.service.ts` (+ spec)
  - `KgaraBulkSyncOptions.accountKeys?`. `start()` kiểm tra từng tài khoản được yêu cầu. `runJob` lấy giao của `getConfiguredAccounts()` với danh sách đã bật và danh sách yêu cầu.
  - DoD: yêu cầu `['OJ']` chỉ quét chi nhánh OJ; yêu cầu MAIN trả 410.
  - Verify: `bunx jest kgara-bulk-sync.service`
- [ ] **2.2.1 V2 sync DTO, port, service**: P0
  - Files: [MODIFY] `src/v2/modules/cases-garage/dto/case-sync.dto.ts`, `legacy-source/legacy-case-sync.port.ts`, `services/case-sync.service.ts` (+ spec)
  - Thêm `accountKeys` (IsIn, mảng). Port gọi assert theo tài khoản. `status()` trả thêm `enabledAccounts`. `syncCase` assert theo `found.accountKey`.
  - DoD: `POST :id/sync` phiếu GR-* trả 410, phiếu GN-* chạy được.
  - Verify: `bunx jest case-sync legacy-case-sync.port case-sync.dto`
- [ ] **2.3.1 Lọc `caseSource` cho danh sách**: P0
  - Files: [MODIFY] `dto/query-cases-garage.dto.ts`, `services/case-list-query.service.ts` (+ spec), `controllers/cases-garage.controller.ts` (`toListFilter`)
  - DoD: SQL có điều kiện đúng cho `KGARA_OJ` và `REGULAR`; bỏ trống thì SQL không đổi.
  - Verify: `bunx jest case-list-query.service`
- [ ] **2.3.2 Export và column-options nhận `caseSource`**: P1
  - Files: [MODIFY] `dto/case-export.dto.ts` và service export liên quan (kiểm khi làm)
  - DoD: xuất Excel từ tab nào thì đúng tập phiếu của tab đó.
  - Verify: `bunx jest case-export`

### Phase 3 — UI (`erp-web`)

- [ ] **3.1.1 Tham số `caseSource` phía client**: P0
  - Files: [MODIFY] `src/v2/modules/cases-garage/api/caseListParams.ts` (+ test), `domain/caseQuery.type.ts`
  - Verify: `bunx vitest run caseListParams`
- [ ] **3.1.2 Tham số hóa hook tab danh sách**: P0
  - Files: [MODIFY] `pages/useGarageCasesListTab.ts`, `hooks/useGarageCaseStatusGroup.ts`
  - Nhận `{ tabKey, tableId, caseSource, label, syncAction? }`, tiền tố URL theo `tabKey`. Hook đang khoảng 330 dòng, quá ngưỡng 250 với `.ts` hook, nên tách phần toolbar ra `garageCasesTab.toolbar.ts` theo `/erp-ui-structure`.
  - DoD: tab cũ giữ `cases.*` và gửi `caseSource=REGULAR`.
  - Verify: `bunx vitest run useGarageCaseStatusGroup GarageCasesPage`
- [ ] **3.1.3 Đăng ký tab `kgara-cn2`**: P0
  - Files: [MODIFY] `pages/GarageCasesPage.tsx`, `pages/GarageCasesPage.tabs.tsx`
  - Tab đặt sau Phiếu dịch vụ, `tableId` riêng (`v2-garage-cases-kgara-cn2-table`), số liệu chip lấy theo tab nếu `useGarageCasesTabStats` hỗ trợ.
  - Verify: `bunx vitest run GarageCasesPage`
- [ ] **3.2.1 Nút và drawer đồng bộ CN2**: P0
  - Files: [MODIFY] `drawers/GarageCaseSyncDrawer.tsx` (prop `accountKeys`), `api/caseSyncApi.ts`, `api/queries/useCaseSyncQueries.ts`
  - Tái dùng drawer V2 sẵn có. Nút chỉ hiện khi `status.enabledAccounts` có `OJ` và người dùng có quyền CREATE garage. Gỡ `@deprecated` ở các phần dùng lại, ghi chú "chỉ TK2".
  - Verify: `bunx vitest run GarageCaseSyncDrawer`
- [ ] **3.2.2 Nút đồng bộ lại từng phiếu**: P1
  - Files: [MODIFY] `hooks/useGarageCaseKgaraSync.ts`, `src/v2/shared/constants/kgaraSync.ts`
  - Thêm `KGARA_SYNC_UI_ACCOUNTS = ['OJ']`. `available` chỉ đúng khi phiếu `accountKey` thuộc danh sách đó. Giữ `KGARA_SYNC_UI_ENABLED=false`, nên V1 vẫn ẩn.
  - Verify: `bunx vitest run CasesGarageDetailDrawer.sync`
- [ ] **3.2.3 i18n VI/EN**: P0
  - Files: [MODIFY] `garageCasesPage.locale.ts`, `garageCaseSync.locale.ts`
  - Key: `v2.garageCasesPage.tabs.kgaraCn2`, nút đồng bộ CN2, thông điệp lỗi 410 TK1.
  - Verify: test locale có sẵn

### Phase 4 — QC

- [ ] **4.1.1 Smoke API**: P0
  - Files: [MODIFY] `erp-api/test/smoke/garage-kgara-sync-off.smoke.mjs`
  - Kiểm: MAIN 410; OJ được nhận khi có `KGARA_SYNC_ACCOUNTS=OJ`; `caseSource` cho ra hai tập rời nhau, cộng lại bằng tổng khi bỏ trống.
  - DB `erp_demo`, chạy `SELECT current_database()` trước.
- [ ] **4.1.2 E2E Playwright**: P0
  - Files: [NEW] `erp-web/e2e/garage-kgara-cn2-tab.e2e.mjs`; [MODIFY] `garage-kgara-sync-off.e2e.mjs`
  - Kiểm: tab CN2 chỉ có mã GN-*; tab Phiếu dịch vụ không có GN-*; nút đồng bộ CN2 mở drawer. Chỉ mở drawer, không bấm chạy thật nếu chưa có `OK` riêng để gọi KGara.
- [ ] **4.1.3 Knowledge-sync**: P1
  - Cập nhật skill `modules/cases-garage`, `modules/garage-cases` (api và web), `erp-e2e-playwright`, `.env.example`, ghi chú AFFiNE nếu có note KGara.
- [ ] **4.1.4 Cổng cuối**: P0
  - `bun run type:check` cả hai repo, `/erp-local-changes-audit`. Commit/push chờ anh yêu cầu.

## AC → Task → Verify

| AC | Nội dung | Task | Verify |
|---|---|---|---|
| AC-1 | Tab `kgara-cn2` chỉ hiện phiếu sync TK2 | 2.3.1, 3.1.1–3.1.3 | jest list, vitest page, E2E |
| AC-2 | Tab Phiếu dịch vụ không còn GN-*, tổng không lẫn | 2.3.1, 3.1.2 | jest list, smoke tổng rời nhau |
| AC-3 | Đồng bộ TK2 bấm tay chạy được (bulk + từng phiếu) | 2.1.1–2.2.1, 3.2.1, 3.2.2 | jest, smoke OJ |
| AC-4 | TK1 vẫn 410, không request ra KGara, không cron | 2.1.1–2.1.3 | jest client, `kgara-no-schedule.spec`, smoke |
| AC-5 | Xuất Excel theo đúng tab | 2.3.2 | jest export |

Consistency Check: đạt. Plan chỉ nới KINDU-5634 cho TK2 theo lựa chọn của anh. Plan không có migration, giữ i18n, giữ ngưỡng file (3.1.2 có tách file).

## Rủi ro và rollback

- Rollback: bỏ `KGARA_SYNC_ACCOUNTS` rồi restart API thì quay về khóa toàn bộ. Code tab tách rời, revert commit web là xong. Không có migration.
- Màn khác gọi list mà không truyền `caseSource` (dashboard, khách hàng, báo cáo) không đổi hành vi.
- Ngoài phạm vi: đặt env trên staging và production, V1, cron, TK1.

## Open Questions

1. Tên tab: "KGara CN2" (`kgara-cn2`), hay anh muốn tên khác (ví dụ "Xe ngoài CN2")?
2. Có cho phép em chạy thử một lượt đồng bộ TK2 thật trên `erp_demo` ở bước QC (có gọi KGara thật) không?

## Sau `OK`

Hỏi anh có tạo Plane (KINDU, Story mới liên kết KINDU-5634) không, tạo xong toàn bộ Task rồi mới sửa file. Bản chốt lưu ở `erp/erp-api/.agents/plans/garage-kgara-cn2-tab/implementation_plan.md`.
