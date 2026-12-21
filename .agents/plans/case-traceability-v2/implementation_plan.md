# KINDU-5314 — Sơ đồ "Chứng từ liên kết" của phiếu dịch vụ V2 đọc dữ liệu V2

Repo: `erp-api` (`erp-master`); `erp-web` chỉ chạy E2E · Track: N/A (sửa trong V2, V1 giữ nguyên) · Structure: `/erp-api-structure`
Consistency Check: đạt · RequestFeedback: true

## Context
- API `GET /api/v2/cases-garage/:id/traceability-graph` gọi `DocumentTraceabilityService` (`src/common`, dùng chung với V1), nên đọc bảng `kgara_*` và `erp_*`.
- Hậu quả trên `erp_demo` (đọc ngày 2026-12-19):
  - 5 phiếu tạo ở V2 trả 404.
  - Hóa đơn gắn ở V2 không hiện. E2E `garage-cases-v2-writes` lỗi ở bước B4.
- Bảng liên kết hóa đơn V2 `case_invoice_links_garage` có 0 dòng; V1 `kgara_case_linked_invoice` có 159 dòng. Đợt migrate KINDU-4961 để lại phần này vì lúc đó chưa có hóa đơn V2. Nay cả 159 hóa đơn đã có trong `finance_invoices`, đúng chiều, không dòng nào bị xóa.
- Nếu chỉ đổi nguồn đọc: 123 liên kết vẫn hiện nhờ số đơn trên hóa đơn, 36 liên kết mất. Phải chuyển dữ liệu trước.
- Kết quả cần đạt: sơ đồ V2 chỉ đọc V2, dạng dữ liệu trả về không đổi, V1 không bị sửa.

**Đính chính so với bản tóm tắt trước:** công nợ 2 phiếu OJ `GR-PDV2608-0060`, `GR-PDV2609-0005` dự kiến **không đổi**. Cả hai đã ở trạng thái tính công nợ. Chuyển liên kết còn tránh lỗi ngược lại: hiện nếu cờ OJ được tính lại, hai phiếu này sẽ bị loại khỏi công nợ vì V2 không thấy hóa đơn.

## 🔎 Tiền lệ trên Plane
| Item | State | Liên quan |
|---|---|---|
| KINDU-5314 | Backlog | Dùng tiếp làm Story |
| KINDU-4077 | Done | Cạnh liên kết hóa đơn và phiếu garage ↔ dòng tiền trên sơ đồ V1; giữ cùng loại cạnh |
| KINDU-4961 | Done | Migrate garage V1 → V2; phần liên kết hóa đơn để lại, làm ở đây |

## 📝 Spec
**Trong phạm vi:** chuyển 159 liên kết trên `erp_demo`; lõi sơ đồ dùng lại được; bộ đọc V2; đổi API phiếu dịch vụ; spec, smoke, E2E, tài liệu.

**Ngoài phạm vi:**
- Sơ đồ sao kê/sổ quỹ (`/api/v1/bank-transactions-core`) và mọi sơ đồ V1. Đề xuất story riêng, dùng lại lõi này.
- Đơn mua, phiếu nhập kho garage: chưa có liên kết với phiếu dịch vụ nên chưa vẽ được.
- Chuyển dữ liệu và deploy staging/production; commit, push.

| AC | Tiêu chí | Task | Cách kiểm |
|---|---|---|---|
| AC-1 | V2 đủ 159 liên kết; chạy lại thêm 0 dòng; cờ và sổ nợ 2 phiếu OJ không đổi | 1.1.1, 1.1.2 | spec, đếm trước/sau |
| AC-2 | 5 phiếu tạo ở V2 trả 200, có nút gốc | 2.2.1, 2.2.3, 4.1.1 | smoke |
| AC-3 | Gắn/gỡ hóa đơn thì sơ đồ đổi theo | 2.2.2, 2.2.3, 4.1.2 | E2E B4 |
| AC-4 | Code V2 không còn gọi service sơ đồ V1 | 2.2.3 | spec ranh giới |
| AC-5 | Thiếu quyền loại chứng từ nào thì loại đó bị che như cũ | 2.1.2, 4.1.1 | spec, smoke |
| AC-6 | 771 phiếu cũ: mọi chỗ lệch với sơ đồ cũ đều có lý do | 4.1.1 | báo cáo so sánh |

## ⚠️ Điểm cần anh biết
- **Không breaking.** `TraceabilityGraphDto`, id nút và id cạnh giữ nguyên: `manual-<id khoản thu chi>`, `e-case-<phiếu>-inv-<hóa đơn>`, `e-case-<phiếu>-txn-<giao dịch>`, `e-inv-<hóa đơn>-txn-<giao dịch>`.
- **Có ghi DB:** thêm 159 dòng vào `case_invoice_links_garage` trên `erp_demo`.
- **Mã phiếu trùng** (`GN-PDV2610-0007`, `GN-PDV2610-0034`, mỗi mã 2 phiếu): chỉ nhận hóa đơn gắn trực tiếp, không dò theo số đơn để khỏi gắn nhầm.
- **Phiếu tạo ở V2 có phiếu thu nối sổ quỹ** hiện đang bị coi là "ngoài ERP". Sẽ hiện đúng giao dịch sổ quỹ, cả ở danh sách thu chi (cùng câu đọc).
- **Bút toán** lấy từ sổ V2 (`journal_entries_finance`), bỏ bút toán đã từ chối hoặc hủy. Bút toán chỉ có ở sổ V1 sẽ không còn trên sơ đồ.
- **Staging/production:** phải chạy script liên kết trước khi deploy bản này. Mỗi DB cần OK riêng.

## 🏛️ Thiết kế
```mermaid
flowchart LR
  C[cases-garage-financials.controller] --> S[CaseDocumentsQueryService]
  S -->|1. kiểm xem được phiếu| D[CaseDetailQueryService]
  S -->|2. dựng sơ đồ| E[core/engines/document-graph]
  E -->|đọc nút kế tiếp| R[CaseGraphReader + helpers/case-graph.sql.ts]
  R --> DB[(bảng V2)]
  E -->|che theo quyền| P[RbacAccessService]
  S -->|3. số tiền V2| M[applyCaseFiguresToGraph]
```

**Lõi `src/v2/core/engines/document-graph/`** (không entity, không tên module):
- `contracts/document-graph.contract.ts`: `DocumentGraphReader { root(id); expand(node) → {nodes, edges} }`. Dùng lại type ở `src/common/dto/document-traceability.dto.ts`.
- `helpers/document-graph.walker.ts`: duyệt rộng, tối đa 3 chặng, không lặp nút hay cạnh.
- `services/document-graph.service.ts`: thiếu user thì từ chối; che theo `RbacAccessService` (giao dịch tiền: đọc được sao kê **hoặc** sổ quỹ); tính tổng. Nút gốc không bị che vì quyền xem phiếu đã kiểm.

**Nguồn đọc V2:**
| Từ | Đến | Nguồn |
|---|---|---|
| Phiếu | Hóa đơn | `case_invoice_links_garage`, và `finance_invoices.settlement_order` = mã phiếu khi mã không trùng |
| Phiếu | Thu chi | `LegacyCaseReader.settlementDetails` (cùng nguồn với danh sách thu chi); có sổ quỹ → nút giao dịch, không có → nút `manual-` |
| Hóa đơn | Giao dịch | `finance_netoff_allocations` còn hiệu lực (cạnh cấn trừ); `cashflow_invoice_links` (cạnh liên kết, bỏ nếu đã có cấn trừ) |
| Hóa đơn | Phiếu khác, hóa đơn thay thế/điều chỉnh | `cases_garage`; `finance_invoices.related_*` |
| Giao dịch | Hóa đơn, phiếu | chiều ngược của các dòng trên |
| Hóa đơn, giao dịch | Bút toán | `journal_entries_finance` theo `source_type` (`INVOICE`, `BANK`, `CASH`) và `source_id` |

Mọi câu đọc bỏ bản ghi đã xóa mềm, dùng tham số `$n`. Phiếu khác trên sơ đồ vẫn không hiện số tiền.

**Script chuyển liên kết:** `INSERT … SELECT … ON CONFLICT DO NOTHING`, giữ `id`, ghi chú và ngày tạo của V1. Chỉ lấy dòng có phiếu và hóa đơn V2 còn hiệu lực, đúng chiều; dòng bị loại in ra kèm lý do. Chạy trong một transaction. Nếu `nextOjExcludeFromDebt` (`rules/case-oj-debt.rules.ts`) báo cờ của phiếu OJ nào sẽ đổi thì dừng, không ghi.

**Hoàn tác:** code thì revert commit. Dữ liệu thì xóa các dòng có `id` trùng `kgara_case_linked_invoice` theo file id script đã ghi; có `pg_dump` bảng này ngay trước khi ghi.

## 📋 Task
Verification chỉ chạy sau OK. Runner: Main Agent. Phase 3 (Web) không có task.

**Phase 1 — DB**
- [x] **1.1.1 Script chuyển liên kết hóa đơn** `[P0]`
  - Files: `[NEW]` `src/v2/modules/cases-garage/legacy-source/legacy-case-invoice-link.source.ts` (+spec), `[NEW]` `src/v2/modules/cases-garage/scripts/migrate-case-invoice-links.ts`; thêm 1 ngoại lệ vào `legacy-boundary.spec.ts`.
  - Theo mẫu `cashflow-garage/scripts/migrate-garage-v1-to-v2.ts`: env tường minh, mặc định chạy thử, ghi cần `--apply --confirm=<DB>`.
  - Verify: `bunx jest src/v2/modules/cases-garage/legacy-source`
- [x] **1.1.2 Chạy trên `erp_demo`** `[P0]`
  - `SELECT current_database()` → chạy thử → `pg_dump` bảng → ghi → chạy lại.
  - DoD: 159 dòng, lần hai thêm 0; cờ và sổ nợ 2 phiếu OJ giống trước.

**Phase 2 — API**
- [x] **2.1.1 Lõi: hợp đồng và duyệt** `[P0]` — `[NEW]` contract, walker (+spec), `index.ts`, `core.manifest.json` (`tier: engines`, `style: engine`).
  - Verify: `bunx jest src/v2/core/engines/document-graph src/v2/v2-layer-boundary.spec.ts`
- [x] **2.1.2 Lõi: che theo quyền và tổng hợp** `[P0]` — `[NEW]` `services/document-graph.service.ts` (+spec).
  - Verify: `bunx jest src/v2/core/engines/document-graph`
- [x] **2.2.1 Đọc phiếu và thu chi** `[P0]` — `[NEW]` `services/case-graph.reader.ts`, `helpers/case-graph.sql.ts` (+spec); sửa `helpers/case-native-settlement.sql.ts` đọc `cashflow_management_id` kèm thông tin sổ quỹ.
  - Verify: `bunx jest src/v2/modules/cases-garage -t "case graph|settlement"`
- [x] **2.2.2 Đọc hóa đơn, giao dịch, bút toán** `[P0]` — `[NEW]` `services/case-graph-finance.reader.ts`, `helpers/case-graph-finance.sql.ts` (+spec: cấn trừ đã đảo, mã trùng, liên kết kèm cấn trừ, bút toán hủy).
  - Verify: `bunx jest src/v2/modules/cases-garage/services/case-graph`
- [x] **2.2.3 Chuyển API sang lõi mới** `[P0]` — sửa `services/case-documents-query.service.ts` (+spec), `cases-garage.module.ts`; thêm `document-traceability.service` vào danh sách cấm của `netoff-flow-finance/v2-legacy-tables-boundary.spec.ts`.
  - Verify: `bunx jest src/v2/modules/cases-garage src/v2/modules/netoff-flow-finance`, `bunx tsc --noEmit`

**Phase 4 — QC**
- [x] **4.1.1 Smoke trên `erp_demo`** `[P0]` — `[NEW]` `test/smoke/case-traceability-v2.smoke.mjs`: 5 phiếu V2, gắn/gỡ hóa đơn, tài khoản thiếu quyền bị che. So 771 phiếu cũ với API V1 `cases/:id/traceability-graph`, chỉ đọc, gọi tuần tự; phân loại từng chỗ lệch.
- [x] **4.1.2 E2E web** `[P0]` — chạy `erp-web/e2e/garage-cases-v2-writes.e2e.mjs`, pass hết kể cả B4.
- [x] **4.2.1 Tri thức** `[P1]` — skill `modules/cases-garage`, `erp-api-structure/references/v2-module.md` (lõi mới), AFFiNE `f9Lz1ALMQm` và `pNIpahgZS4`, `/sync-agents`.
  - Verify: `sync-agents.sh --check`, `validate-agent-system.sh`

## Verification tổng
- `bunx jest src/v2`, `bun run check:ci`.
- API chạy lại trên port trong `.env`; smoke và E2E dùng tài khoản `ai-test-*`, chạy lần lượt vì cùng ghi `erp_demo`.

## Plane (sau OK)
Dùng KINDU-5314 làm Story, tạo 10 task con `[v2-layers] X.Y.Z …`, ngày 25/01–27/01/2027 như đang đặt. Cycle cuối của đợt này kết thúc 16/01, nên tạo thêm cycle 25/01–29/01 nếu chưa có.

## ⏸️ Session Checkpoint
- **Active Task**: không còn; cả 10 task đã PASS (2026-12-19). `bunx jest src/v2` 5095 pass, `check:ci` pass, smoke pass, E2E `garage-cases-v2-writes` 28/28 (sửa bước B5 theo giao diện mở thẳng drawer gốc).
- **So 771 phiếu đồng bộ trên `erp_demo`** (2026-12-19): 738 phiếu 200 ở cả hai bản, 33 phiếu 404 ở cả hai (đã xóa bên KGara). Lệch có lý do: ngày khoản thu chi và dòng tiền V1 lùi 1 ngày (múi giờ); tên người trả V1 bỏ trống; tiền phiếu theo cách tính V2; bút toán chỉ có ở sổ V1; `GR-PDV2608-0037`, `GR-PDV2608-0031` đã nối dòng tiền ở V2; phiếu thu chia nhiều phiếu dịch vụ hiện đủ. Không mất hóa đơn nào.
- **Chưa kiểm trên API thật**: che theo quyền (hai tài khoản thử đều đọc được mọi loại); có spec.
- **Git**: chưa commit (`erp-api`, và 1 file E2E ở `erp-web`). Không commit `.agents/plans/reconciliation-core/wip/`.
- **Còn lại ngoài phạm vi**: chạy script liên kết trên staging/production trước khi deploy; sơ đồ sao kê/sổ quỹ và hóa đơn V2 vẫn dùng service V1.
