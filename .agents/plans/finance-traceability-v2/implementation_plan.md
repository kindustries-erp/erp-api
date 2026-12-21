# Sơ đồ "Chứng từ liên kết" của hóa đơn, sao kê và sổ quỹ V2 đọc dữ liệu V2

Repo: `erp-api`, `erp-web` (`erp-master`) · Track: N/A (sửa trong V2, V1 giữ nguyên)
Structure: `/erp-api-structure` + `/erp-ui-structure` + `/standardize-drawer`
Consistency Check: đạt · RequestFeedback: true · Plane: tạo sau OK

## Context
KINDU-5314 đã chuyển sơ đồ phiếu dịch vụ sang lõi `document-graph`, chỉ đọc bảng V2. Hai chỗ còn lại:

- **Hóa đơn V2**: `GET /api/v2/invoices/:id/traceability` vẫn gọi service sơ đồ V1. Đây là ngoại lệ import cuối cùng trong spec ranh giới.
- **Sao kê, sổ quỹ V2**: API chưa có route sơ đồ. Drawer ở `/cashflow-management-v2` cũng chưa có sơ đồ.

Số liệu `erp_demo` (đã kiểm `current_database()`, 2026-12-19):
- 2.190 dòng tiền V2, trong đó 5 dòng sổ quỹ chỉ có ở V2 nên sơ đồ V1 không thể có.
- 1.971 cấn trừ còn hiệu lực: V1 và V2 khớp hết từng cặp và số tiền. **Không cần chuyển dữ liệu.**
- Không có đơn mua, đơn bán, phiếu kho nào nối với hóa đơn, nên bỏ các loại nút này không làm mất gì trên `erp_demo`.

Kết quả cần đạt: ba sơ đồ V2 dùng chung một bộ đọc, code V2 không còn gọi service sơ đồ V1.

## 🔎 Tiền lệ trên Plane
| Item | State | Liên quan |
|---|---|---|
| KINDU-5314 | Done | Lõi và bộ đọc V2; dùng lại |
| KINDU-5294, KINDU-5305 | Done | Route và tab sơ đồ hóa đơn V2; giữ contract, đổi nguồn đọc |
| KINDU-4077 | Done | Cạnh liên kết và phiếu garage ↔ dòng tiền ở V1; giữ cùng loại cạnh |

Quyết định đề xuất: tạo Story mới trong module `v2-layers`, liên kết tới KINDU-5314.

## 📝 Spec
**Trong phạm vi:** bộ đọc dùng chung; đổi nguồn sơ đồ hóa đơn; route sơ đồ dòng tiền; tab sơ đồ trong drawer dòng tiền V2; mở chứng từ từ sơ đồ bằng drawer V2; test, smoke, E2E, tài liệu.

**Ngoài phạm vi:**
- Mọi API và màn hình V1.
- Drawer sao kê/tiền mặt cũ (`bank-statements`). V1 và sơ đồ phiếu dịch vụ V2 đang dùng chung, toàn bộ API của nó là V1.
- Đơn mua, đơn bán, phiếu kho trên sơ đồ V2.
- Commit, push, deploy.

| AC | Tiêu chí | Task | Cách kiểm |
|---|---|---|---|
| AC-1 | Sơ đồ phiếu dịch vụ không đổi sau khi dời bộ đọc | 2.1.1, 2.1.2, 4.1.1 | spec, so JSON trước/sau |
| AC-2 | Sơ đồ hóa đơn chỉ đọc V2; spec ranh giới không còn ngoại lệ import | 2.2.1 | spec |
| AC-3 | Sơ đồ dòng tiền trả 200 cho cả 5 dòng chỉ có ở V2 | 2.2.2, 4.1.1 | smoke |
| AC-4 | Dòng khác chi nhánh hoặc đã xóa: 404; thiếu quyền nguồn: 403; chứng từ không có quyền: bị che | 2.2.2 | spec |
| AC-5 | So với V1: mọi chỗ lệch đều có lý do | 4.1.1 | báo cáo so sánh |
| AC-6 | Dòng tiền nhiều hóa đơn nhất (57) trả trong 1 giây ở p95 | 2.1.3, 4.1.1 | đo trên API local |
| AC-7 | Drawer dòng tiền V2 có tab sơ đồ; cấn hoặc gỡ thì sơ đồ tải lại | 3.1.2, 3.1.3, 4.1.2 | vitest, E2E |
| AC-8 | Bấm hóa đơn, dòng tiền, phiếu dịch vụ trên sơ đồ thì mở drawer V2 | 3.1.1, 4.1.2 | vitest, E2E |

## ⚠️ Điểm cần anh biết
1. **Tab sơ đồ nằm ở drawer dòng tiền V2, không sửa drawer cũ.** Đổi riêng sơ đồ trong drawer cũ sẽ làm màn hình V1 hiện dữ liệu V2, trong khi nút cấn trừ ngay cạnh vẫn ghi vào V1.
2. **Còn một chỗ chưa xử lý:** từ sơ đồ phiếu dịch vụ V2, bấm giao dịch vẫn mở drawer cũ. Theo code thì 5 dòng chỉ có ở V2 sẽ không mở được (chưa chạy thử), và cấn trừ ở đó ghi vào V1. Chưa đổi được ngay vì drawer V2 còn thiếu tab hạch toán và tab đối tác. Em đề xuất story riêng.
3. **Drawer dòng tiền V2 lọc theo chi nhánh đang chọn.** Bấm từ hóa đơn sang dòng tiền của chi nhánh khác sẽ báo không tải được.
4. **Bút toán** lấy từ sổ V2. Bút toán chỉ có ở sổ V1 không còn trên sơ đồ hóa đơn, giống sơ đồ phiếu dịch vụ.
5. **Không breaking:** giữ `TraceabilityGraphDto`, đường dẫn và cách bọc dữ liệu của API hóa đơn. Không đổi schema, không migrate.
6. **E2E có ghi `erp_demo`:** gắn rồi gỡ một liên kết, trả lại như cũ ở cuối.

## 🏛️ Thiết kế
```mermaid
flowchart LR
  C[cases-garage] --> G
  I[invoices-finance] --> G
  F[cashflow-vouchers-management] --> G
  G[module document-graph-finance<br/>FinanceGraphReader] --> E[core/engines/document-graph<br/>duyệt, che quyền, tổng hợp]
  G --> DB[(bảng V2)]
```
Mỗi module kiểm quyền xem chứng từ gốc trước, rồi gọi `FinanceGraphService.build(loại, id, userId)`.

**Module mới `src/v2/modules/document-graph-finance/`** (không controller, không entity):
- Nhận các file đang ở `cases-garage`: `case-graph.reader`, `case-graph-finance.reader`, `case-graph.sql`, `case-graph-finance.sql`, `case-graph.mapper` và spec.
- Phần mở rộng nút giữ nguyên. Phần thêm mới chỉ là đọc nút gốc theo loại `GARAGE_CASE`, `INVOICE`, `BANK_TXN`.
- Dùng lại `InvoiceRelationQueryService`.
- Tránh import vòng: module này không import `CasesGarageModule`. Câu đọc thu chi của `LegacyCaseReader.settlementDetails` tách thành `cases-garage/helpers/case-settlement-detail.sql.ts`, cả hai bên cùng dùng.

**Lõi:** hiện mở từng nút một, nên dòng tiền 57 hóa đơn phải đọc 57 lượt nối tiếp. Đổi sang mở theo từng chặng, tối đa 4 nút cùng lúc, gộp kết quả theo thứ tự cũ để dữ liệu trả về không đổi.

**Route mới:** `GET /api/v2/cashflow-vouchers-management/:id/traceability-graph`, quyền `READ_ANY` như chi tiết. Facade dùng lại `detail.findOne` (chi nhánh, xóa mềm) và `access.assertSource` (quyền theo nguồn), trả thẳng `TraceabilityGraphDto`.

**Web:** thêm `openV2TraceDocument(node)` cạnh `traceability.openDocument.ts`. Hóa đơn, dòng tiền, phiếu dịch vụ mở qua `useV2GlobalDocumentDrawerStore` (đã kiểm quyền); loại khác dùng `openErpDocument`; khoản ngoài hệ thống (`isOffSystem`) không mở.

**Hoàn tác:** revert commit từng repo. Không có dữ liệu cần trả lại.

## 📋 Task
Verification chỉ chạy sau OK. Runner: Main Agent. Phase 1 (DB) không có task.

**Phase 2 — API** (`erp/erp-api`)
- [x] **2.1.1 Tách câu đọc thu chi của phiếu** `[P0]`
  - Files: `[NEW]` `cases-garage/helpers/case-settlement-detail.sql.ts`, `[MODIFY]` `cases-garage/legacy-source/legacy-case.reader.ts`
  - Trước khi sửa: lưu JSON sơ đồ của các phiếu mẫu để so ở 4.1.1.
  - DoD: `settlementDetails` trả như cũ.
  - Verify: `bunx jest src/v2/modules/cases-garage/legacy-source`
- [x] **2.1.2 Module `document-graph-finance`** `[P0]`
  - Files: dời 5 file và spec bằng `git mv`; `[NEW]` `finance-graph.service.ts`, `document-graph-finance.module.ts`; `[MODIFY]` `cases-garage.module.ts`, `case-documents-query.service.ts`
  - DoD: có nút gốc cho 3 loại; `cases-garage` không còn bản sao.
  - Verify: `bunx jest src/v2/modules/document-graph-finance src/v2/modules/cases-garage/services/case-documents src/v2/v2-layer-boundary.spec.ts`
- [x] **2.1.3 Lõi mở nút theo chặng** `[P0]`
  - Files: `[MODIFY]` `core/engines/document-graph/helpers/document-graph.walker.ts` (+spec)
  - DoD: thứ tự nút, cạnh, độ sâu như cũ; không quá 4 lượt cùng lúc.
  - Verify: `bunx jest src/v2/core/engines/document-graph`
- [x] **2.2.1 Sơ đồ hóa đơn dùng bộ đọc V2** `[P0]`
  - Files: `[MODIFY]` `invoices-finance/services/invoice-documents-query.service.ts` (+spec), `invoices-finance.module.ts`, `netoff-flow-finance/v2-legacy-tables-boundary.spec.ts` (bỏ ngoại lệ import)
  - Verify: `bunx jest src/v2/modules/invoices-finance/services/invoice-documents src/v2/modules/netoff-flow-finance/v2-legacy`
- [x] **2.2.2 Route sơ đồ dòng tiền** `[P0]`
  - Files: `[MODIFY]` `controllers/cashflow-management-read.controller.ts` (+spec), `cashflow-vouchers-management.facade.ts` (+spec), module
  - DoD: đủ các trường hợp 200, 403, 404 và che quyền.
  - Verify: `bunx jest src/v2/modules/cashflow-vouchers-management -t "traceability"`, `bunx tsc --noEmit`

**Phase 3 — Web** (`erp/erp-web`)
- [x] **3.1.1 Mở chứng từ bằng drawer V2** `[P0]`
  - Files: `[NEW]` `v2-document-traceability/utils/traceability.openV2Document.ts` (+test); `[MODIFY]` `index.ts`, `InvoiceTraceabilityPanel.tsx`, `useTraceabilityMiniAdapter.tsx` (bỏ hai bản tự viết)
  - Verify: `bunx vitest --run src/v2/shared/components/organisms/v2-document-traceability/utils src/v2/modules/invoices-finance/drawers/panels`
- [x] **3.1.2 API và tab "Chứng từ liên kết"** `[P0]`
  - Files: `[NEW]` `CashflowManagementDrawer.documents.tsx` (+test, story); `[MODIFY]` `cashflowManagementApi.ts`, `CashflowManagementDrawer.tabs.tsx`, `.nav.hook.ts`, `.steps.ts`, locale VI+EN
  - DoD: chỉ xem; chỉ gọi API khi mở tab; mọi người xem được dòng tiền đều có tab; dùng được ở 390px.
  - Verify: `bunx vitest --run src/v2/modules/cashflow-vouchers-management/drawers`
- [x] **3.1.3 Tải lại sơ đồ sau khi cấn, gỡ, gắn liên kết** `[P0]`
  - Files: `[MODIFY]` các mutation cấn trừ và liên kết trong `cashflow-vouchers-management/api/mutations` (+test): làm mới khóa `v2-traceability-graph`
  - Verify: `bunx vitest --run src/v2/modules/cashflow-vouchers-management/api`

**Phase 4 — QC**
- [x] **4.1.1 Smoke và so với V1 trên `erp_demo`** `[P0]`
  - Files: `[NEW]` `test/smoke/finance-traceability-v2.smoke.mjs` (chỉ đọc)
  - 5 dòng chỉ có ở V2; toàn bộ dòng tiền và hóa đơn có cấn trừ so với sơ đồ V1, phân loại từng chỗ lệch; sơ đồ phiếu dịch vụ so với bản đã lưu.
  - Đo thời gian riêng, không chạy việc khác cùng lúc.
- [x] **4.1.2 E2E** `[P0]`
  - Files: `[MODIFY]` `erp-web/e2e/cashflow-management-v2.e2e.mjs`: gắn hóa đơn → thấy trên sơ đồ → bấm mở drawer hóa đơn V2 → gỡ → nút biến mất.
  - Chạy thêm `garage-cases-v2-writes` để chắc sơ đồ phiếu dịch vụ không hỏng.
- [x] **4.2.1 Tri thức** `[P1]`
  - Skill module ở API: `cases-garage`, `cashflow-vouchers-management`, `erp-invoice`, và `[NEW]` `document-graph-finance`; ở Web: `cashflow-vouchers-management`, `erp-invoice`; `erp-api-structure/references/v2-module.md`.
  - AFFiNE `f9Lz1ALMQm` (đang ghi code KINDU-5314 chưa commit, cần sửa) và `pNIpahgZS4`.
  - Verify: `sync-agents.sh --check`, `validate-agent-system.sh`

## Verification tổng
- API: `bunx jest src/v2`, `bun run check:ci`. Web: `bunx vitest --run --maxWorkers=4`, `bun run check:ci`.
- Chạy lại API và web theo port trong `erp-api/.env`. Smoke và E2E chỉ dùng tài khoản `ai-test-*`, chạy lần lượt.
- Hai tài khoản test đọc được mọi loại chứng từ, nên phần che quyền chỉ kiểm bằng spec.

## Plane (sau OK)
Story `[v2-layers] 4. Sơ đồ chứng từ hóa đơn, sao kê, sổ quỹ V2 đọc dữ liệu V2` và 11 task con, ngày 28/01–29/01/2027, trong cycle 25/01–29/01 đang có. Nếu số 4 đã dùng thì lấy số kế tiếp.

## Kết quả so sánh trên `erp_demo` (2026-12-19)
- Phiếu dịch vụ: 776/776 giống từng byte so với trước khi sửa (743 trả 200, 33 trả 404).
- Dòng tiền: đủ 2190 dòng. V1 trả 404 cho 5 dòng chỉ có ở V2, V2 trả 200 cả 2190.
- Hóa đơn: V2 trả 200 cho cả 2837; so với V1 trên mẫu đều 284 hóa đơn, không so hết vì API V1 quá chậm (284 sơ đồ hết 17 phút với 3 luồng).
- Lệch có lý do: ngày giao dịch (V1 hiện sớm một ngày, V2 khớp ngày lưu), nhãn trạng thái và nhãn cạnh, bút toán chỉ có ở sổ V1, phiếu liên quan không hiện tiền, thêm hóa đơn thay thế, 2 khoản thu chi V1 hiện trùng với chính dòng tiền gốc.
- Lệch do dữ liệu: hóa đơn `fe9d8f30` mất cạnh điều chỉnh vì `invoice_no_normalized` rỗng (1322/5100 hóa đơn V2 bị vậy, có từ trước).
- Thời gian: dòng 57 hóa đơn p50 489 ms, p95 540 ms.
- E2E: `cashflow-management-v2` 14/14, `garage-cases-v2-writes` 28/28.

## ⏸️ Session Checkpoint
- **Plane**: Story KINDU-5339; task KINDU-5340 (2.1.1) đến KINDU-5350 (4.2.1).
- **Active Task**: không còn, 11/11 task xong.
- **Git**: đã commit trên `erp-master` cả hai repo. Không commit `.agents/plans/reconciliation-core/wip/`.
- **Đề xuất story riêng**: bù `invoice_no_normalized`; thay drawer cũ mở từ sơ đồ phiếu dịch vụ; nhấp đúp vào thẻ sơ đồ không mở chứng từ.
