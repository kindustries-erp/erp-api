# Story A — Kiến trúc tầng V2 và hợp đồng flow chung (erp-api + erp-web)

Track: N/A (tái cấu trúc V2, V2 chưa có người dùng thật nên được phép phá tương thích) · Structure: /erp-api-structure + /erp-ui-structure · Plane: tạo sau OK
Consistency Check: đạt (xem cuối plan)
Story B (đối chiếu) tạm dừng. Plan của B: `erp/erp-api/.agents/plans/reconciliation-core/implementation_plan.md`. B chạy lại sau Story A, đổi đích thành `core/engines/reconciliation` và dùng FlowResult.

## Context
Có 3 vấn đề, anh đã xác nhận cả ba:

1. **Core lẫn lộn.** Có 38 thư mục `src/v2/core/*-core` nằm phẳng. Trường `style` trong manifest dùng 4 giá trị nhưng không thống nhất: `orchestrator` được gắn cho cả rbac, link-override, cashflow-vouchers. Đọc tên không biết core đó là khung luồng nghiệp vụ, dữ liệu gốc, công cụ hay hạ tầng.
2. **Mỗi orchestration có hợp đồng riêng.** Tham chiếu chứng từ, chiều tiền, số dư, xem trước, chống ghi trùng, động từ đảo/hủy, dạng kết quả và lỗi đều khác nhau. `sourceType` mang 3 nghĩa khác nhau. `runInTransaction` cùng phần phát sự kiện sau commit bị chép ở 4 core.
3. **Hạch toán bị gọi thẳng.** `PostingFlowService` được gọi trực tiếp từ 4 chỗ:
   - netoff after-commit;
   - đối chiếu sao kê;
   - `cashflow-vouchers-management`;
   - `invoices-finance`.

**Kết quả mong muốn:**
- Core chỉ chứa lõi trừu tượng, chia thành 4 tầng.
- Module là nơi xử lý chính, có 3 vai, đọc ra từ tên.
- Mọi lệnh ghi của flow dùng chung một hợp đồng (`FlowResult`), có `dryRun`, có `Idempotency-Key`, và gom lỗi về `issues`.
- Hạch toán chạy qua event.
- Có spec kiểm ranh giới tầng chạy trên CI.

Anh đã chốt:
- Web core giữ cách chia theo họ (quy tắc `core/<họ>`). Web chỉ đổi hợp đồng.
- Bus event viết nội bộ trong core, không thêm thư viện.
- Tạm dừng B. Giữ nguyên file của B; migration của B không commit.

## 🔎 Tiền lệ trên Plane
| Item | State | Giống/khác |
|---|---|---|
| KINDU-261, 266, 1343 (core.manifest.json) | Done | Tạo manifest. Đợt này chuẩn hóa `style`/`layer` |
| KINDU-4345, 4638, 4070, 4832 (netoff, posting, links flow-core) | Done | Tạo các flow core. Đợt này đưa vào `core/flows/*` và dùng chung base |
| KINDU-2358 (boundary spec cases-garage) | Done | Mẫu spec ranh giới. Đợt này viết spec cho toàn V2 |
| KINDU-5193 (Story B đối chiếu) | In Progress | Tạm dừng, đặt `relates_to` + chạy sau Story A |

Quyết định: (c) tạo mới.
- Plane module: `v2-layers`.
- Story: `[v2-layers] 1. Kiến trúc tầng V2 và hợp đồng flow chung`.

## 📝 Spec

### Bảng xếp tầng core API (38 thư mục → 4 tầng)
Tên thư mục mới bỏ hậu tố `-core` và `-flow`. Import có dạng `@/v2/core/<tầng>/<tên>`.

| Tầng | `style` | Được import | Thư mục |
|---|---|---|---|
| `platform` | platform | platform | base, auth, rbac, audit, branches, users, file-attachments, notifications, scheduler, table-preferences |
| `engines` | engine | platform, engines | reconciliation, approval, link-override, xlsx, spreadsheet, einvoice-gdt, ai-hub, export-jobs |
| `data` | data | platform, engines, data | banks, business-partners, calendar-events, cases, cashflow-vouchers, chart-of-accounts, company-profile, employees, goods-receipts, invoices, items, loans, procurement-orders, procurement-requests |
| `flows` | flow | platform, engines, data, `flows/base` | base (mới), netoff, debts, cashflow-links, posting, procurement, inventory-movements |

Đã quét quan hệ import giữa các core hiện tại. Tất cả đã khớp ma trận trên, trừ 1 chỗ: `einvoice-gdt-core/original-pdf/invoice-captcha-solver.service.ts` đang import V1 `@/ai-hub-core`.

### Vai module (đọc từ tên, spec tự kiểm)
- `*-process-*`: điều phối tổng, ghép nhiều module.
  - Đổi `procurement-flow-garage` thành `procurement-process-garage`. Module này không có controller nên không đổi route.
- `*-flow-*`: một nghiệp vụ, có sổ riêng. Gồm `netoff-flow-finance`, `posting-flow-finance`, `cashflow-links-flow-finance`.
- Còn lại là module dữ liệu. Module dữ liệu được phép cài flow core cho sổ của chính nó, ví dụ `cashflow-garage` cài debts.

Luật:
- Chỉ module giữ route HTTP mới được import module `-process-`; module process không import ngược module đó (ví dụ `goods-receipts-garage` import `procurement-process-garage`). Ngoại lệ (anh chốt 2026-12-18): process được import entity và type (`entities/`, `contracts/`, `*.types.ts`) của module giữ route, không import module, service, controller.
- Module `-flow-` không import module `-flow-` khác. Muốn ghép thì đi qua process; muốn phản ứng thì đi qua event. Ngoại lệ (anh chốt 2026-12-18): được import mảnh SQL chỉ đọc `helpers/*.sql.ts` của flow khác.
- Core không import `@/v2/modules/**` và không import V1. Chỉ được import `@/v2/core/**` và `@/common/**`.

### Hợp đồng flow chung (`core/flows/base/contracts/flow.contract.ts`)
```ts
DocumentRef { type: string; id: string; code: string | null }
Balance     { ref: DocumentRef; total: number; used: number; adding: number; remaining: number }
FlowIssue   { code: string; severity: 'error' | 'warning'; message: string; ref: DocumentRef | null; rowNumber: number | null }
FlowResult<T> { operation: string; dryRun: boolean; replayed: boolean; data: T; balances: Balance[]; issues: FlowIssue[] }
FlowCommandMeta { actorId: string | null; idempotencyKey: string | null; dryRun: boolean; note: string | null }
```

Quy ước chung:
- **Lệnh ghi:** bắt buộc header `Idempotency-Key`. Body có dạng `{ dryRun?, note?, ...các trường riêng }`. Route cũ `/preview` bị bỏ, thay bằng `dryRun: true`.
- **Lỗi:** HTTP 400 với body `{ message, issues }`. Cảnh báo nằm trong `issues` với `severity: 'warning'`.
- **Động từ:**
  - `apply`: ghi.
  - `reverse`: đảo dòng sổ (chỉ thêm dòng mới, không xóa).
  - `cancel`: hủy chứng từ.
  - `discard`: bỏ nháp hoặc bỏ lô.
- **Tên trường:**
  - `scope` thay cho `sourceType` ở posting.
  - Chiều tiền dùng `direction: 'IN' | 'OUT'`. Phiếu garage thêm `direction`; `voucherType` chỉ còn là nhãn.
  - Tham chiếu chứng từ dùng `DocumentRef` thay cho các id đặt tên tự do.

### Endpoint đổi hợp đồng (Breaking)
| Flow | Endpoint API | Client web |
|---|---|---|
| Cấn trừ | `POST netoff-flow-finance/allocations` (gộp `/preview`), `POST allocations/:id/reverse` | `cashflow-vouchers-management/api/cashflowNetoffApi.ts`, `invoices-finance/api/invoiceNetoffApi.ts` |
| Liên kết | `POST cashflow-links-flow-finance/vouchers/:id/invoice-links`, `POST invoices/:id/voucher-links`, `DELETE …` | `cashflowInvoiceLinksApi.ts`, `invoiceVoucherLinkApi.ts` |
| Hạch toán | `POST posting-flow-finance/sync` (`sourceType` → `scope`), `approve`, `reject/:id`, `cancel/:id` | `core/journal-entries/api/journalEntriesApi.ts` |
| Công nợ PDV | `POST/PATCH cashflow-garage/vouchers`, `:id/status`, `:id/cancel`, `debts/allocations`, `allocations/:id/reverse`, `vouchers/:id/management-link` | `cases-garage/api/caseVouchersApi.ts`, các client vouchers garage |
| Nhập hàng | `POST garage-goods-receipts/save-and-post`, `:id/post`, `:id/cancel` | `purchase-receipts/api/garageGoodsReceiptsApi.ts`, `garage-procurement-orders/api/garageOrderReceipts.ts` |

Endpoint đối chiếu (A, B) sẽ dùng `FlowResult` trong Story B, không làm hai lần.

### Phạm vi
**Trong phạm vi:**
- Chuyển 38 core vào 4 tầng; sửa khoảng 1.060 import, gồm 127 file V1. Sửa import là việc máy móc, không tách file V1.
- Đổi tên `procurement-process-garage`.
- `flows/base`: hợp đồng chung, `AbstractFlow`, lưu khóa idempotency.
- `platform/flow-events`: bus event nội bộ.
- Đưa 6 flow lên hợp đồng chung.
- Hạch toán chạy qua event.
- Spec kiểm ranh giới tầng.
- Sửa generator plop cho đúng tầng mới.
- Web: kiểu dữ liệu và component chung, sửa các client nằm trong bảng trên.
- Cập nhật tài liệu.

**Ngoài phạm vi:**
- Chia lại web core theo tầng.
- Đối chiếu: làm ở Story B.
- `payment-process-garage` và việc hạch toán phiếu garage: làm ở Story C.
- Đổi route của module.
- Job dọn khóa idempotency cũ.
- Sync xuống các nhánh downstream.

### Tiêu chí chấp nhận
- **AC-1:** `src/v2/core` chỉ còn 4 thư mục `platform|engines|data|flows`. Mỗi manifest có `layer` và `style` khớp bảng xếp tầng. Không còn import `@/v2/core/*-core`.
- **AC-2:** Spec `src/v2/v2-layer-boundary.spec.ts` kiểm ma trận import giữa các tầng core, kiểm luật vai module, và kiểm core không import module hay V1. Spec pass mà không cần allowlist.
- **AC-3:** Cả 6 flow (netoff, links, posting, debts, procurement, inventory qua procurement) kế thừa `AbstractFlow`. Không còn bản `runInTransaction` tự viết.
- **AC-4:** Mọi endpoint trong bảng Breaking:
  - trả `FlowResult`;
  - đòi `Idempotency-Key` (gửi lại cùng key thì `replayed: true`, không ghi lần hai);
  - hỗ trợ `dryRun` (ghi rồi rollback, không phát event);
  - khi lỗi trả 400 `{message, issues}`.
- **AC-5:** Không module nào import `PostingFlowService` ngoài `posting-flow-finance`. Hạch toán vẫn được dựng lại sau cấn trừ, sau khi sửa sổ quỹ V2 và sau khi sửa hóa đơn (kiểm bằng smoke).
- **AC-6:** Web dùng chung type `FlowResult` và các component `FlowIssues`/`FlowBalances` (i18n `v2.flowResult.*`, có VI/EN). Các client trong bảng Breaking chạy đúng (kiểm bằng E2E).
- **AC-7:** Có tài liệu:
  - `erp-api-structure` gồm bảng tầng, ma trận import, vai module, hợp đồng FlowResult;
  - generator plop sinh core đúng tầng;
  - skill module đã sửa đường dẫn;
  - AFFiNE đã cập nhật.

| AC | Task | Verification |
|---|---|---|
| AC-1 | 2.1.1, 2.1.2, 2.1.6 | tsc, `/usr/bin/grep -rn "v2/core/[a-z-]*-core" src test` rỗng, jest core |
| AC-2 | 2.1.3, 2.1.4, 2.1.5 | `bunx jest src/v2/v2-layer-boundary.spec.ts` |
| AC-3 | 2.2.2, 2.3.3–2.3.7 | jest từng flow, `/usr/bin/grep runInTransaction` chỉ còn trong `flows/base` |
| AC-4 | 1.1.1, 2.2.1–2.2.3, 2.3.1, 2.3.3–2.3.7, 4.1.1 | spec từng flow (replay, dryRun, issues), smoke |
| AC-5 | 2.2.4, 2.3.1, 2.3.2, 4.1.1 | boundary spec, smoke netoff và sổ quỹ (có bút toán sau thao tác) |
| AC-6 | 3.1.1–3.2.5, 4.1.2 | vitest, tsc, E2E |
| AC-7 | 2.1.6, 4.2.1 | `validate-agent-system.sh`, `/sync-agents --check`, chạy thử plop ở chế độ dry-run |

## ⚠️ User Review Required (Breaking Changes)
- **Response của mọi endpoint trong bảng Breaking đổi dạng.** Web phải sửa cùng đợt. Tất cả smoke và E2E liên quan phải cập nhật. API và web phải deploy demo cùng lúc.
- **Lệnh ghi phải có `Idempotency-Key`.** Script ngoài hoặc V1 gọi các endpoint này sẽ bị 400. Đã quét: không có script hay V1 nào gọi.
- **Bảng mới `idempotency_keys_flow`.** Migration tự chạy khi deploy demo.
- **Migration của Story B** (`20261218100000-standardize-reconciliation-batches*`) chuyển tạm sang thư mục plan B, để `migration:run` và CI không chạy nó trước khi có entity mới.
- **Đổi tên module** `procurement-flow-garage` thành `procurement-process-garage`. Route không đổi.

## 🏛️ Thiết kế kỹ thuật

```mermaid
flowchart TB
  subgraph MOD[modules]
    P[procurement-process-garage]
    F1[netoff-flow-finance] ; F2[cashflow-links-flow-finance] ; F3[posting-flow-finance]
    D[cashflow-garage, invoices-finance, cashflow-vouchers-management, goods-receipts-garage…]
  end
  subgraph CORE[core]
    FB[flows/base: FlowResult, AbstractFlow, idempotency]
    FL[flows/netoff, debts, cashflow-links, posting, procurement, inventory-movements]
    DA[data/*] ; EN[engines/*] ; PL[platform/* + flow-events]
  end
  P --> D
  F1 --> D
  F1 & D -. "publish DOCUMENT_CHANGED" .-> PL
  PL -. "subscribe" .-> F3
  FL --> FB
  FL --> DA & EN
  DA --> EN
  FB & DA & EN --> PL
```

**`AbstractFlow`** (`core/flows/base/services/abstract-flow.service.ts`, không có `@Injectable`) gộp mẫu từ 4 chỗ đang có:
- `AbstractNetoffFlowService.runInTransaction` + `PreviewRollback`;
- `AbstractDebtFlowService`;
- `AbstractCashflowLinksFlowService`;
- `procurement-flow-core/services/abstract-transactional-flow.service.ts`.

Các hàm:
- `run(meta, work)`: kiểm idempotency, mở transaction, chạy `work(manager, emit, issues)`.
  - Có issue `error` thì ném `FlowRejectedException` (400 `{message, issues}`).
  - `dryRun` thì rollback và không phát event.
  - Commit xong thì lưu kết quả theo key, rồi phát event. Lỗi khi phát event chỉ ghi log.
- `runWithin(manager, emit, …)`: dùng khi đang ở trong transaction của process.

**Idempotency** (`core/platform/flow-idempotency`):
- Bảng `idempotency_keys_flow`, khóa chính `(operation, key)`, gồm `actor_id`, `result jsonb`, `created_at`.
- Ghi trong cùng transaction với lệnh. Trùng key thì trả `result` đã lưu với `replayed: true`.
- Platform core được có bảng riêng, theo tiền lệ `audit-core`. Lúc làm sẽ kiểm lại tiền lệ này.
- Netoff giữ thêm khóa theo dòng trong sổ riêng như hiện nay.

**Bus event** (`core/platform/flow-events`):
- `FlowEventBus` `@Global` gồm `publish(events)` và `subscribe(type, handler)`. Handler đăng ký trong `onModuleInit`, theo mẫu `FileOwnerRegistry`.
- Event `DOCUMENT_CHANGED { scope: 'CASHFLOW' | 'INVOICE', ids, actorId }`.
- `posting-flow-finance` đăng ký nghe event này và gọi `refreshQuietly`.

**Codemod:** `.agents/skills/erp-api-structure/scripts/move-v2-cores.ts`
- Bảng ánh xạ cũ → mới.
- `--dry-run` để in danh sách thay đổi; `--apply` để `git mv` và viết lại import trong `src test scripts plop-templates plopfile.mjs .agents`.

**Bảo mật và đồng thời:**
- Giữ nguyên guard và quyền của mọi controller.
- Khóa idempotency gắn theo `operation`, kèm `actor_id` để kiểm. Key lấy từ header, giới hạn 100 ký tự.
- `dryRun` đi đúng đường ghi rồi rollback, nên không lộ thêm dữ liệu ngoài những gì chạy thật sẽ trả.
- Thứ tự khóa và transaction của từng flow giữ nguyên, chỉ đổi vỏ ngoài.

**Rollback:**
- Code: revert commit, cả hai repo cùng lúc.
- DB: `migration:revert` xóa bảng `idempotency_keys_flow`. Không đụng dữ liệu nghiệp vụ.

## 📋 Task Breakdown

**Phase 0 — Chuẩn bị**
- [ ] **0.1.1** Tạm dừng Story B.
  - Chuyển `src/migrations/20261218100000-standardize-reconciliation-batches{,.spec}.ts` sang `.agents/plans/reconciliation-core/wip/`.
  - Plane: KINDU-5197 (2.1.3) về Todo, Story 5193 về Todo.
  - Verify: `git status`; `/usr/bin/grep -rl 20261218100000 src` rỗng.

**Phase 1 — DB**
- [ ] **1.1.1** Migration `CreateIdempotencyKeysFlow` + spec.
  - Bảng `idempotency_keys_flow(operation varchar(60), key varchar(100), actor_id varchar(64), result jsonb, created_at timestamptz)`, khóa chính `(operation, key)`.
  - Có `down()`.
  - Verify: `bunx jest src/migrations/<ts>-create-idempotency-keys-flow.spec.ts`.

**Phase 2 — API**
- 2.1 Tầng và ranh giới
  - [ ] **2.1.1** Codemod `move-v2-cores.ts` + spec bảng ánh xạ.
    - Verify: `bun .agents/skills/erp-api-structure/scripts/move-v2-cores.ts --dry-run`, jest spec của codemod.
  - [ ] **2.1.2** Chạy `--apply`: chuyển 38 core, viết lại import, đặt `layer`/`style` trong manifest.
    - Task này sửa nhiều file nhưng hoàn toàn do script tạo ra.
    - Verify: `bunx tsc --noEmit`, `bunx jest src/v2/core`, grep tên cũ rỗng.
  - [ ] **2.1.3** Đổi tên `procurement-flow-garage` thành `procurement-process-garage`: thư mục, class, `app.module`.
    - Verify: `bunx jest src/v2/modules/procurement-process-garage`, tsc.
  - [ ] **2.1.4** Bỏ import V1 `@/ai-hub-core` trong `engines/einvoice-gdt`, dùng client của `engines/ai-hub`.
    - Verify: jest einvoice-gdt.
  - [ ] **2.1.5** Viết `src/v2/v2-layer-boundary.spec.ts`: ma trận tầng, vai module (chỉ module giữ route import process, process không import ngược; flow không import flow), core không import module/V1.
    - Có allowlist tạm cho 4 chỗ gọi posting; allowlist này phải rỗng khi xong 2.3.2.
    - Verify: `bunx jest src/v2/v2-layer-boundary.spec.ts`.
  - [ ] **2.1.6** Plop `api-core`: hỏi tầng, sinh vào `src/v2/core/<tầng>/<tên>`, manifest có `layer`. Sửa đường dẫn trong `plop-templates`.
    - Verify: chạy plop sinh thử vào thư mục scratch rồi xóa, tsc.
- 2.2 Nền flow
  - [ ] **2.2.1** `flows/base/contracts/flow.contract.ts` + helper `toBalance`, `issue()` + spec.
    - Verify: `bunx jest src/v2/core/flows/base/contracts`.
  - [ ] **2.2.2** `AbstractFlow` + `FlowRejectedException` + spec (commit/rollback, dryRun không phát event, issue error → 400, lỗi phát event chỉ log).
    - Verify: `bunx jest src/v2/core/flows/base/services`.
  - [ ] **2.2.3** `platform/flow-idempotency`: entity, store, `IdempotencyKey` decorator/pipe đọc header + spec (replay, khác operation, thiếu key → 400).
    - Verify: jest thư mục đó.
  - [ ] **2.2.4** `platform/flow-events`: `FlowEventBus`, `FlowEventsModule` (`@Global`, import trong `app.module`) + spec.
    - Verify: jest thư mục đó.
- 2.3 Đưa từng flow lên hợp đồng chung. Mỗi task gồm: core kế thừa `AbstractFlow`; facade trả `FlowResult`; controller đòi key; spec có replay, dryRun, issues; sửa smoke tương ứng.
  - [ ] **2.3.1** Posting.
    - Nghe `DOCUMENT_CHANGED`.
    - `sync/approve/reject/cancel` trả FlowResult; DTO đổi `sourceType` thành `scope`.
    - Verify: `bunx jest src/v2/modules/posting-flow-finance src/v2/core/flows/posting`.
  - [ ] **2.3.2** Thay 4 chỗ gọi thẳng posting bằng `publish(DOCUMENT_CHANGED)`:
    - `netoff-after-commit.service.ts`;
    - `reconciliation-apply.service.ts`;
    - `cashflow-vouchers-management-write.facade.ts` + `cashflow-posting.service.ts`;
    - `invoices-finance.service.ts`.
    - Xóa allowlist.
    - Verify: jest 3 module này + boundary spec.
  - [ ] **2.3.3** Netoff.
    - Bỏ `/preview`, thay bằng `dryRun`.
    - `sources/targets` chuyển thành `balances`; `errors` chuyển thành `issues`.
    - `NetoffTargetAllocationDto.sourceType` chuyển thành `source: DocumentRef`.
    - Verify: `bunx jest src/v2/core/flows/netoff src/v2/modules/netoff-flow-finance`.
  - [ ] **2.3.4** Links: `data: {linked, skipped}`, cặp ở dạng `DocumentRef`.
    - Verify: jest `flows/cashflow-links` + module.
  - [ ] **2.3.5** Debts, phần phiếu garage.
    - `AbstractDebtFlowService` gộp vào `AbstractFlow`.
    - Lệnh ghi phiếu (POST, PATCH, status, cancel) trả FlowResult, có `balances` là số dư nợ của các PDV bị ảnh hưởng.
    - Row có thêm `direction`.
    - Verify: `bunx jest src/v2/core/flows/debts src/v2/modules/cashflow-garage/services`.
  - [ ] **2.3.6** Debts, phần phân bổ: `debts/allocations`, `:id/reverse`, `management-link` trả FlowResult.
    - Verify: `bunx jest src/v2/modules/cashflow-garage/controllers`.
  - [ ] **2.3.7** Procurement.
    - `AbstractTransactionalFlow` thay bằng `AbstractFlow`.
    - Nhập hàng (post, save-and-post, cancel) trả FlowResult, `balances` là dòng PO (đặt / đã nhận).
    - `inventory-movements` giữ vai cổng tồn kho.
    - Verify: `bunx jest src/v2/core/flows/procurement src/v2/modules/procurement-process-garage src/v2/modules/goods-receipts-garage`.

**Phase 3 — Web** (giữ cách chia core theo họ)
- [ ] **3.1.1** `src/v2/shared/api/flowResult.ts`:
  - các type;
  - `flowRequest()`: tự sinh `Idempotency-Key` cho mỗi lần thao tác, gửi lại cùng key khi retry, bóc `FlowResult`, đổi lỗi 400 thành `issues`.
  - Có test.
  - Verify: `bunx vitest --run src/v2/shared/api`.
- [ ] **3.1.2** `src/v2/shared/components/flow-result/`:
  - `FlowIssues` (lỗi, cảnh báo, dòng số);
  - `FlowBalances` (bảng số dư);
  - locale `v2.flowResult.*` VI/EN; test và story.
  - Verify: vitest thư mục đó.
- [ ] **3.2.1** Cấn trừ: `cashflowNetoffApi.ts`, `invoiceNetoffApi.ts` và drawer/hook đang dùng (xem trước bằng `dryRun`).
  - Verify: `bunx vitest --run src/v2/modules/cashflow-vouchers-management src/v2/modules/invoices-finance src/v2/core/netoff`.
- [ ] **3.2.2** Liên kết: `cashflowInvoiceLinksApi.ts`, `invoiceVoucherLinkApi.ts`.
  - Verify: vitest 2 module.
- [ ] **3.2.3** Hạch toán: `core/journal-entries/api/journalEntriesApi.ts` (`scope`, FlowResult).
  - Verify: `bunx vitest --run src/v2/core/journal-entries src/v2/modules/journal-entries-finance`.
- [ ] **3.2.4** Phiếu và phân bổ garage: `cases-garage/api/caseVouchersApi.ts` và các client vouchers garage. Sau khi ghi hiện `FlowBalances`.
  - Verify: `bunx vitest --run src/v2/modules/cases-garage src/v2/modules/cashflow-vouchers-garage src/v2/core/debts`.
- [ ] **3.2.5** Nhập hàng: `garageGoodsReceiptsApi.ts`, `garageOrderReceipts.ts`.
  - Verify: `bunx vitest --run src/v2/modules/inventory-movements-garage src/v2/modules/garage-procurement-orders`.

**Phase 4 — QC và giao hàng**
- [ ] **4.1.1** Smoke trên `erp_demo`.
  - Trước khi chạy: báo `current_database` và chạy `migration:run` (chỉ có bảng idempotency).
  - Các file smoke:
    - `netoff-flow-finance` (thêm: replay, dryRun, có bút toán sau khi cấn);
    - `cashflow-vouchers-management` (có bút toán sau khi sửa);
    - `garage-cashflow-v2`, `garage-cashflow-rules`, `garage-cashflow-qr`;
    - `garage-debts-*`;
    - `garage-v2-standalone`, `garage-v2-branch-scope`;
    - `operating-expenses-garage`;
    - `procurement`, `save-and-act`.
- [ ] **4.1.2** E2E (`ai-test-admin`):
  - `cashflow-netoff-v2`, `posting-flow-finance`;
  - `garage-debts-v2`, `garage-cashflow-v2`, `garage-cases-bulk-voucher`, `garage-cases-v2-writes`;
  - `garage-procurement`, `garage-save-and-act`, `classification-accounts-v2`.
- [ ] **4.2.1** Tri thức.
  - `erp-api-structure` SKILL + `references/v2-module.md`: bảng tầng, ma trận import, vai module, FlowResult, cách dùng codemod.
  - Sửa đường dẫn core trong skill module (dùng codemod).
  - Skill web: `react-ui-structure` / `erp-web` (shared flow-result).
  - `/sync-agents`, `validate-agent-system.sh`.
  - AFFiNE: `[ERP] erp-structure-standards` + f9Lz1ALMQm.
- [x] **4.2.2** Commit → `pull --rebase` → push `erp-master` cả hai repo (API trước, web ngay sau), theo dõi CI cho tới khi xanh.
  - Không commit migration của B.
  - Không sync downstream.

## Verification tổng
- API:
  - `bunx tsc --noEmit`;
  - `bunx jest src/v2 src/migrations/<ts>-create-idempotency-keys-flow.spec.ts`;
  - eslint;
  - grep `v2/core/[a-z-]*-core` rỗng;
  - grep `PostingFlowService` chỉ còn trong `posting-flow-finance`.
- Web: `bunx tsc --noEmit`; `bunx vitest --run src/v2`; eslint.
- Smoke 4.1.1 và E2E 4.1.2 chạy trên `erp_demo`. CI xanh ở cả hai repo.

Consistency Check: đạt.
- Mỗi AC có task và verification.
- Thứ tự DB → API → Web → QC.
- Core không import module.
- Web giữ quy tắc `core/<họ>`. Phần dùng chung đặt ở `shared`.
- i18n có VI/EN.
- Codemod chỉ sửa đường dẫn import trong file V1, không tách file V1.
- File mới đều dưới ngưỡng dòng. `AbstractFlow` dự kiến dưới 200 dòng.

## ⏸️ Session Checkpoint
- **Plane**: module `v2-layers` `990990f0-57cf-4050-9370-b678398f0411`; Story KINDU-5229 `17831e3f-85a8-4960-aea9-a76c1ee5e95b`; task KINDU-5230 (0.1.1) … KINDU-5259 (4.2.2) theo thứ tự X.Y.Z. Cycle: current `712654d0…` (0.1.1, 1.1.1), next `5b7e40c2…` (2.1.1–2.3.4), `a82b79f5…` (2.3.5–3.2.5), `f9ac876a…` (4.x). Story B KINDU-5193 về Todo, task 5197–5210 dời sang cycle `70271246…` (12/01–16/01).
- **Active Task**: không còn, Story 5229 Done 2026-12-19 (4.2.2: API `72cf547a`, web `cf04b7fd` đã push, CI xanh, demo chạy đúng hai bản này, `erp_demo` có đủ hai migration idempotency; 4.2.1 đã commit; audit toàn bộ commit chưa push: đạt, bổ sung spec `garage-procurement-request-flow.service`; 4.1.2 erp-web `cf04b7fd`; 4.1.1 erp-api `226444f7`; 3.2.5 erp-web `e39fff60`; 3.2.4 erp-web `e1c63d0a`; 3.2.3 erp-web `f4138f74`; 3.2.2 erp-web `d77d1958`; 3.2.1 erp-web `6d02284e`; 3.1.2 erp-web `d6a3259b`; 3.1.1 erp-web `ee35c71c`; 2.3.7 `84f7f390`, 2.3.6 `e94115a0`, 2.3.5 `2f4c4757`, 2.3.1 `8ac93662`, 2.3.2 `9b987bb9`, 2.3.3 `c9a0093d`, 2.3.4 `c6341706` đã commit local, chưa push; 2.2.1 → 2.2.4 đã push `947ef6c0`).
- **Git**: 0.1.1 → 2.1.6 đã push `a40ee223`, CI xanh, demo chạy bản này. Các task 2.3.x đổi response nên API và web phải lên cùng lúc.
- **Tiến độ**: 0.1.1 → 4.1.1 Done (4.1.1: `erp_demo` không còn migration chờ; 15 smoke pass trên code mới nhất; thêm ca ba lệnh cùng khóa đồng thời, ca bút toán dựng lại sau cấn/đảo, smoke mới `posting-refresh` cho sổ quỹ và hóa đơn; `garage-v2-branch-scope` thêm SĐT khách; bỏ `garage-debts-legacy-split` vì kiểm luồng V1 → V2 đã gỡ) (3.2.5: ghi sổ, lưu và nhập kho, hoàn nhập phiếu nhập qua `flowRequest`, API core trả `FlowResult`; toast báo tiến độ đơn mua từ `balances` thay vì mở hộp số dư; `garageOrderReceipts.ts` chỉ đọc danh sách nên không đổi; E2E `garage-procurement` gửi khóa và kiểm `balances`, `garage-save-and-act` đọc `data` sẵn nên không đổi, chưa chạy) (3.2.4: ghi phiếu garage qua `flowRequest`; công nợ đổi thì hiện `GarageVoucherBalancesModal` trong drawer, modal phiếu DV và trang danh sách; 7 E2E garage gửi khóa và đóng hộp số dư qua `e2e/garage-voucher-helpers.mjs`, chưa chạy) (3.2.3: `sync` và `approve` trả cả `FlowResult` cho màn hình, lỗi từng chứng từ hiện bằng `V2FlowIssues`; nút "Duyệt dù lệch nguồn" chỉ gửi lại bút toán có mã `SOURCE_CHANGED`, không có thì ẩn; `apiCall` của E2E nhận thêm headers; E2E `posting-flow-finance`, `classification-accounts-v2` đã sửa, chưa chạy) (3.2.2: gắn/gỡ liên kết ở 2 module qua `flowRequest`; E2E `cashflow-netoff-v2`, `cashflow-management-v2` gửi khóa khi dọn, chưa chạy) (3.2.1: hộp xác nhận cấn trừ chạy thử `dryRun` qua `useNetoffDraft.onPreview`, hiện `V2FlowBalances`/`V2FlowIssues`, khóa nút khi còn lỗi; đổi số tại dòng và gỡ không chạy thử; E2E `cashflow-netoff-v2` đã sửa, chưa chạy, bước A2 còn kiểm công nợ V1 nên xem lại ở 4.1.2) (3.1.2: theo chuẩn atomic nên tên là `V2FlowIssues` ở `molecules/v2-flow-issues`, `V2FlowBalances` ở `organisms/v2-flow-balances`, không có thư mục `flow-result/`; tên cột, đơn vị, nhãn loại chứng từ truyền qua `labels`, `unit`, `typeLabels`) (3.1.1: `shared/api/flowResult.ts` gồm type, `flowRequest`, `readFlowIssues`, `hasFlowErrors`; lỗi giữ dạng axios để `extractV2ApiError` vẫn dùng được; khóa giữ 10 phút theo nội dung lệnh khi chưa rõ kết quả, nên màn hình không cần tự giữ khóa) (2.3.7: xóa `AbstractTransactionalFlow`, `SaveAndActPort`; nhập hàng, PO, PR kế thừa `AbstractFlow`; `post`, `save-and-post` (POST/PATCH), `cancel` phiếu nhập trả `FlowResult`, mã lỗi `RECEIPT_RULE`, `balances` là dòng đơn mua; người bấm lệnh ghi vào sổ tồn và sự kiện; PO/PR `save-and-submit` giữ response cũ; jest src/v2 804 suite / 5008 test; HTTP thật đã thử trên PGlite; smoke `procurement`, `save-and-act` đã sửa, chưa chạy) (2.3.6: `debts/allocations`, `:id/reverse`, `management-link` trả `FlowResult`; mã lỗi `ALLOCATION_RULE`, `MANAGEMENT_LINK_RULE`, 409 chỉ còn cho phân bổ đã đảo và phiếu đang gắn dòng khác; khóa sổ có tiền tố `manual:`/`manual-reverse:`; bỏ `requireIdempotencyKey` của module; `linkWithin`/`unlinkWithin` giữ nguyên cho đối chiếu; jest src/v2 805 suite / 5008 test; HTTP thật đã thử trên PGlite; smoke `cashflow-vouchers-management` mục D đã sửa, chưa chạy; web chưa có màn hình nào gọi 3 route này) (2.3.5: xóa `AbstractDebtFlowService`, 3 service ghi của `cashflow-garage` kế thừa `AbstractFlow<DebtFlowEvent>`; cổng sự kiện nhận cả lô; POST/PATCH/status/cancel phiếu trả `FlowResult`, `balances` theo `debts_garage`; row thêm `direction`; luật nhập phiếu thành `issues` mã `VOUCHER_RULE`; lý do hủy lưu `extra_data.statusNote`; phân bổ tay, management-link và đối chiếu giữ response cũ; thêm `internalFlowMeta`; jest src/v2 804 suite / 5002 test; HTTP thật với entity thật đã thử trên PGlite; smoke đã sửa, chưa chạy) (2.3.4: `AbstractCashflowLinksFlowService` kế thừa `AbstractFlow`; link trả `data {linked, skipped}`, gỡ trả `data {unlinked}`, cặp là `{source, target}` dạng `DocumentRef`; bỏ `linkedCount/skippedCount`; hook `assertPair` thành `checkPair`; ghi chú gỡ lưu ở `extra_data.removeNote`; jest src/v2 804 suite / 4997 test; HTTP, replay, dryRun, 409, DELETE không body đã thử trên PGlite; smoke đã sửa, chưa chạy) (2.3.3: `AbstractNetoffFlowService` kế thừa `AbstractFlow`: `apply`, `reverse`, `applyWithin`; bỏ `/preview`, `execute`, `runInTransaction`; `ReconciliationApplyService` cũng kế thừa `AbstractFlow`, response route đối chiếu giữ nguyên; `reverse` bắt buộc khóa, `reason` thành `note`; khóa trên 80 ký tự được băm trong sổ; jest src/v2 804 suite / 4998 test; replay, dryRun, 409, 400 đã thử trên PGlite; smoke đã sửa, chưa chạy) (2.3.2: netoff after-commit, đối chiếu áp/hoàn tác, sửa dòng tiền, sửa/phân loại hóa đơn phát `DOCUMENT_CHANGED`; netoff và invoices bỏ import `PostingFlowFinanceModule`; `cashflow-vouchers-management` còn import module này vì hạch toán tay dùng `CashflowPostingSourceAdapter`; boundary spec hết allowlist; jest src/v2 804 suite / 4992 test; DI 4 module đã thử trên PGlite) (2.3.1: `AbstractPostingFlowService` kế thừa `AbstractFlow`; lệnh cả lô một transaction, mỗi chứng từ một savepoint, chứng từ lỗi là `issues` mức warning; `sync` nhận `scope`; `reason` của reject/cancel đổi thành `note`; `approve` trả `[{id, ok, entryNo}]`; `PostingFlowService` nghe `DOCUMENT_CHANGED`; thêm `FlowCommandDto`, `toFlowMeta`, `NO_FLOW_EVENTS` vào flows/base; jest 119 suite / 653 test; savepoint, replay, dryRun và DI đã thử trên PGlite) (2.2.4: `platform/flow-events` gồm `FlowEventBus` (`subscribe(type, name, handler)`, `publish(events)` gộp id theo scope + actor, chờ người nghe, lỗi chỉ ghi log), `FlowEventsModule` global đã import ở `app.module`; chưa module nào phát hay nghe) (2.2.3: `platform/flow-idempotency` gồm `@IdempotencyKey()`, `IDEMPOTENCY_KEY_HEADER`, `hashRequest`, `FlowIdempotencyStore`, cổng `FlowIdempotencyPort` (dời từ flows/base); migration `20261218180000-add-idempotency-request-hash` chưa chạy trên DB nào; `AbstractFlow.run({operation, meta, payload}, work)`; cùng khóa khác nội dung/ghi chú/người gửi → 409) (2.2.2: `AbstractFlow<TEvent>` với `run(operation, meta, work)` và `runWithin(context, work)`; cổng `FlowEventPort`, `FlowIdempotencyPort` (`claim`/`save`) trong `contracts/flow-runner.contract.ts`; `dryRun` trả lỗi trong `issues` (200), không ném 400; `FlowRejectedException` nêu 3 lỗi đầu trong `message`) (2.2.1: `core/flows/base` gồm `contracts/flow.contract.ts`, `helpers/flow-contract.helper.ts` (`toBalance` mặc định 2 số lẻ, số lượng dùng `QUANTITY_DIGITS` = 3, `remaining` âm khi vượt; `issue()` mặc định `error`), manifest, barrel; helper ở `helpers/` nên verify bằng `bunx jest src/v2/core/flows/base`) (2.1.6: plop `api-core` hỏi `kindInput` + `tierInput`, sinh `src/v2/core/<tầng>/<tên>`, contract đặt theo tên lá; manifest thêm `serviceKind` (kiểu service cũ engine|abstract-services|orchestrator, khôi phục từ HEAD cho 16 core; codemod cũng đã sửa để giữ khóa này); thin/workflow đọc `serviceKind`; `bun test plop-helpers` 141 pass; sinh thử 2 core vào scratch rồi chép tạm vào src: tsc 0, jest pass, đã xóa; skill plop-generate cập nhật) (2.1.5: `src/v2/v2-layer-boundary.spec.ts` 6 test; dời `ManagementVoucherLinkAdapter` + SQL phiếu quản trị sang `cashflow-vouchers-management/adapters|helpers/management-voucher-link.*`; thêm manifest `platform/base`; allowlist chờ 2.3.2: 4 file gọi PostingFlowService + cặp netoff-flow-finance → posting-flow-finance; jest src/v2 766 suite pass) (2.1.4: captcha solver gọi `AI_GATEWAY_PORT` (token mới trong `engines/ai-hub`), `OriginalPdfProvidersModule` nối token với `AiGatewayClient`; tier `AI_HUB_EINVOICE_CAPTCHA_TIER` mặc định low, featureCode `EINVOICE_CAPTCHA`; gateway trả 503 khi 9router 401/403; không sửa file V1; core chỉ còn import `@/v2/core` và `@/common`) (2.1.3: đổi tên thư mục, file, class `GarageProcurementProcess*`; chỉ `goods-receipts-garage` import; jest 17 suite pass) (đã dời 38 core; sửa tay thêm 2 spec dựng đường dẫn bằng `join` và 2 tài liệu; tsc sạch, jest toàn bộ 1134 suite pass; còn tham chiếu `customer-claims-core` trong `plop-helpers/apiCoreData.test.mjs` để 2.1.6 xử lý) (codemod dry-run: 38 thư mục, 889 file, 1283 chỗ sửa; spec chạy bằng `bunx jest --rootDir .agents/skills/erp-api-structure/scripts move-v2-cores`) (migration `20261218090000-create-idempotency-keys-flow`, chưa chạy trên DB nào); migration B đã dời sang `.agents/plans/reconciliation-core/wip/*.ts.wip`.
- **Lệch plan**: manifest đã có `layer: api|web`, nên tầng ghi ở khóa mới `tier` (`platform|engines|data|flows`); `family` = `<tier>/<tên>`; `permissionPattern` giữ nguyên.
- **Luật process (anh chốt 2026-12-18)**: chỉ module giữ route mới import module process; process không import ngược.
- **Story riêng bỏ `erp_`**: KINDU-5269 `40116ed5-cc8e-4d31-9313-20c12084e4a3` (Backlog, module `v2-layers`, relates_to 5229, 19/01–23/01/2027); cần plan riêng trước khi tạo task.
- **Lưu ý môi trường**: 9router tạm không hoạt động (anh báo 2026-12-18): smoke/E2E có gọi AI (captcha tải PDF gốc, đọc hóa đơn) chưa kiểm được.
- **Lệch plan (2.1.6)**: manifest có thêm `serviceKind`, vì `style` giờ theo tầng mà plop cần kiểu service để chọn template.
- **Lệch plan (2.2.3)**: không có entity vì test `apiCoreLayout` cấm `@Entity` trong core (tiền lệ audit cũng chỉ là base abstract); kho khóa dùng SQL thuần.
- **Lệch plan (2.3.3)**: `dryRun` của cấn trừ dừng trước bước chèn phân bổ mới (như xem trước cũ) để upload file đối chiếu lớn không chậm thêm; `created` rỗng. 3.2.1 phải sửa: đảo gửi `Idempotency-Key`, `items[].source.id|code` thay `sourceId|code` ở `targets/:id/allocations`. 3.2.2: POST và DELETE link phải gửi `Idempotency-Key`, đọc `data.linked/skipped` thay số đếm.
- **Chưa push 2.3.x riêng**: web hiện tại gọi `sync/approve/reject/cancel` theo hợp đồng cũ (thiếu `Idempotency-Key`, `sourceType`, `reason`, đọc `errors`), nên phải lên cùng 3.1.1 và 3.2.x. 3.2.3 sửa cả `e2e/posting-flow-finance.e2e.mjs` và `e2e/classification-accounts-v2.e2e.mjs`.
- **3.2.4 phải sửa**: POST/PATCH/status/cancel phiếu garage gửi `Idempotency-Key`, đọc dòng phiếu ở `data`, đọc `balances`; gồm `caseVouchersApi.ts`, `garageCashflowApi.ts` và các E2E garage gọi API trực tiếp.
- **3.2.5 phải sửa**: 4 route ghi sổ/hủy phiếu nhập gửi `Idempotency-Key`; đọc phiếu ở `data`, không còn `message`; lỗi nghiệp vụ là 400 `issues` (trước có 409).
- **4.2.1 (2026-12-19)**: mẫu plop `core-orchestrator` sinh service kế thừa `AbstractFlow` (sinh thử `flows/scaffold-check`: tsc, eslint, jest, plop test pass, đã xóa); `erp-api-structure` thêm mục 0c (tầng, vai module) và 0d (`FlowResult`); workflow, `plop-generate`, `erp-suppliers` sửa đường dẫn cũ; AFFiNE `pNIpahgZS4` và `f9Lz1ALMQm` đã cập nhật; chạy `sync-agents --sync`.
- **4.1.2 (2026-12-19, `erp_demo`)**: 12/13 bài E2E pass: `cashflow-netoff-v2` 37, `cashflow-management-v2` 11, `posting-flow-finance` 20, `classification-accounts-v2` 16, `garage-cashflow-v2` 39, `garage-cashflow-splits` 8, `garage-debts-v2` 15, `garage-payment-progress` 8, `garage-case-reconciliation` 18, `garage-procurement` 93, `garage-save-and-act` 27, `garage-cases-bulk-voucher` 6. Đã sửa lỗi của 3.2.4: hộp công nợ sau khi ghi không đóng được ở trang phiếu dịch vụ (`closeBalances`). `cashflow-netoff-v2` cập nhật theo giao diện mới, A2 kiểm V1 đứng yên; `E2E_PARTNER_TAX_CODE=0304909397` (khách cũ đã cấn đủ).
- **Còn lỗi, có từ trước Story A, tách thành KINDU-5314 `f6e4f98c-3d11-4f36-9045-857a4320f375` (Backlog, cần plan riêng; anh chốt 2026-12-19)**: `garage-cases-v2-writes` 25 pass, 1 fail (B4). `cases-garage/:id/traceability-graph` gọi `DocumentTraceabilityService` (common, dùng chung với V1) đọc `kgara_cases`, `kgara_case_linked_invoice`, `erp_invoices`: phiếu chỉ có ở V2 trả 404 (5/5 phiếu trên `erp_demo`), hóa đơn gắn ở V2 không hiện. Hướng sửa: bộ đọc sơ đồ riêng cho V2, không đụng service V1.
- **Resume**: Story A xong. Tiếp theo: plan KINDU-5314 (chờ OK), KINDU-5269, Story B KINDU-5193.
