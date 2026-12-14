# Cấn trừ V2: lõi orchestration dùng chung (sao kê/sổ quỹ ↔ hóa đơn) và đối chiếu bằng file Excel

## Context
`/cashflow-management-v2` chưa cấn trừ được, đó là phần cản việc thay V1 lớn nhất. Hiện V1 ghi `erp_invoice_voucher_netoff` từ nhiều đường (sao kê, công nợ HĐ, hóa đơn, garage KGara, script), xóa cứng, không lịch sử, đường gắn từ sao kê không khóa và không chặn vượt số tiền.

Đợt này dựng lõi orchestration cấn trừ V2 (lõi + adapter hóa đơn + API + web), thiết kế để sau này cắm thêm công nợ và thu garage V2 mà không sửa lõi.

**Anh đã chốt**
- V2 có **sổ cấn trừ riêng**; đối chiếu với V1 và migrate dần.
- Làm lõi + API + web.
- Hạn mức tiền **tách theo loại đích**: một dòng tiền cấn đủ hóa đơn vẫn gắn được phiếu thu garage.
- Có **tải và upload file Excel đối chiếu**: hệ thống rà khác biệt, hỏi xác nhận rồi mới cập nhật; lưu file và lịch sử để tra soát, hoàn tác.
- Trong file được sửa **cấn trừ + nhãn**; số tiền, ngày, diễn giải gốc bị khóa.

Track T2 · `erp-api`, `erp-web` · `erp-master` · Có 2 migration · Structure: `/erp-api-structure`, `/erp-ui-structure` (Phần B) · DB dev `erp_demo` (chạy `SELECT current_database();` và báo anh trước khi ghi). Không chạy migration/script trên production trong đợt này.

## Bước 0 (làm ngay sau OK)
- Plane: chuyển KINDU-4305 (`09f0dc47-0d82-4c76-8236-f304e1d64e95`) và KINDU-4283 (`d5689ae2-1b4a-428a-b04f-905874fc7d84`) sang Done (`6035ebcb-1d33-4fcf-b571-42dda3d332e0`).
- Tạo Story + Task con cho đợt này (module `cashflow-vouchers`), lưu plan tại `.agents/plans/netoff-flow-v2/` ở hai repo, ghi memory quyết định "sổ cấn trừ V2 riêng, migrate dần".

## Thiết kế

```mermaid
flowchart LR
  API["api/v2/netoff-flow-finance"] --> F["netoff-flow-finance"]
  F --> CORE["core/netoff-flow-core: khóa → đồng bộ cặp liên quan → kiểm → ghi → sau commit"]
  CORE --> S["SourcePort: dòng tiền V2"]
  CORE --> T["TargetPort: hóa đơn"]
  CORE --> L["LedgerPort: finance_netoff_allocations"]
  CORE --> B["LegacyBridgePort: erp_invoice_voucher_netoff"]
  CORE -.sau commit.-> H["bút toán sao kê, gán chi nhánh HĐ, audit"]
```

### Lõi `src/v2/core/netoff-flow-core` (không biết bảng nào)
- Khái niệm: **nguồn** (tiền), **đích** (khoản được thanh toán), **pool** hạn mức, **phân bổ** `{sourceId, targetId, amount}`. Lệnh nhận nhiều dòng nên làm được 1-N và N-1.
- Cổng: `NetoffSourcePort.lock`, `NetoffTargetPort {targetType, pool, allOrNothing, lock}`, `NetoffLedgerPort {used, apply, reverse}` (cùng ngữ nghĩa `apply/reverse/idempotencyKey` như `DebtSettlementPort`), `NetoffBridgePort {syncBeforeWrite, mirror}` (tùy chọn), sự kiện sau commit.
- Engine thuần, tính theo đồng: số tiền > 0, cùng chiều thu/chi, không trùng dòng, không vượt dư của đích, không vượt dư của nguồn **trong pool**, đích `allOrNothing` phải đúng cả khoản, đích bị chặn thì báo lý do.
- `AbstractNetoffFlowService`: `preview`, `allocate`, `reverse` trong một transaction; khuôn `runInTransaction`/`publishAfterCommit` theo `cashflow-links-flow-core/services/abstract-cashflow-links-flow.service.ts`.

### Khả năng cắm thêm (đợt sau, không sửa lõi)

| Luồng | Nguồn | Đích | Pool | Nơi lưu |
| :-- | :-- | :-- | :-- | :-- |
| Đợt này | dòng tiền | hóa đơn | `INVOICE` | `finance_netoff_allocations` |
| Công nợ HĐ theo đối tác | dòng tiền | nhiều HĐ của đối tác | `INVOICE` | như trên |
| Thu garage | dòng tiền | phiếu thu garage (`allOrNothing`) | `GARAGE` | `cashflow_management_id` |
| Công nợ garage | phiếu thu chi | khoản nợ | `DEBT` | `debt_allocations_garage` qua `GarageDebtSettlementService` |

Đợt này chứng minh bằng contract test với hai adapter giả (một từng phần, một `allOrNothing`), chưa viết adapter garage.

### Sổ V2 và chuyển tiếp từ V1
- Bảng `finance_netoff_allocations`: `source_type/source_id`, `target_type/target_id`, `pool`, `amount`, `idempotency_key` (unique), `reversal_of_id`, `reversed_at`, `reverse_reason`, `origin` (`NATIVE`/`LEGACY`), `mirrored_at`, `note`, `actor_id`, mốc thời gian. Không sửa, không xóa: đổi số = đảo rồi ghi mới (mẫu `core/debts-core/entities/base-debt-allocation.entity.ts`).
- **V2 → V1:** mỗi lệnh ghi soi sang `erp_invoice_voucher_netoff` (tổng theo cặp) trong cùng transaction, để công nợ và hóa đơn V1 thấy đúng.
- **V1 → V2, đồng bộ khi chạm:** trong transaction, sau khi khóa, kéo các cặp V1 của đúng nguồn/đích đó vào sổ V2 (thêm, chỉnh số, đảo nếu V1 đã xóa) rồi mới tính dư. Không cần móc vào các đường ghi V1.
- **V1 → V2, migrate dần:** script đối chiếu theo khoảng ngày, mặc định dry-run, `--apply --confirm=<db>`; báo `V1_ONLY`, `V2_ONLY`, `AMOUNT_DIFF`, nguồn/HĐ bị cấn vượt.
- Toàn bộ chạm V1 nằm trong một adapter (`legacy/legacy-netoff-bridge.adapter.ts`); tắt V1 thì gỡ file này.
- Thứ tự khóa: dòng V2 → dòng `erp_bank_transactions` → hóa đơn theo id (khớp `invoice-debts-net-off.service.ts`, tránh deadlock).

### Quy tắc hóa đơn
- Dư HĐ = tổng − sổ V2 còn hiệu lực − `erp_invoice_adjustment_netoff`.
- Chặn trạng thái thuế 4, 6 (`assertNetoffChangeAllowed`, `NETOFF_BLOCKED_TAX_STATUSES`); không cấn HĐ điều chỉnh/âm (trạng thái 3).
- HĐ ra ↔ dòng thu, HĐ vào ↔ dòng chi. Chặn giao dịch vay (`assertNotBankLoanTransaction`).
- Sau commit: gán chi nhánh cho HĐ chưa có (`InvoiceBranchService.assign`), làm mới bút toán qua `refreshJournalEntriesForBankTransaction` (lỗi chỉ log).

### API `api/v2/netoff-flow-finance`
`GET sources/:id` (đã cấn, còn lại, các phân bổ, cảnh báo lệch V1) · `GET sources/:id/suggestions` · `POST preview` · `POST allocations` (header `Idempotency-Key`) · `POST allocations/:id/reverse`.
Quyền: đọc theo nguồn BANK/CASH (`CashflowSourceAccessService`) + `INVOICES:READ`; ghi/đảo thêm `UPDATE` đúng nguồn như V1. `@AuditLog` cho ghi và đảo.
Gợi ý dùng lại `cashflow-invoice-link-scorer.helper.ts` (chuyển xuống core), thêm số dư còn lại.

### Web
- `src/v2/core/netoff`: bảng phân bổ dùng chung (dư nguồn, chọn đích, nhập số, xem trước, cảnh báo, danh sách đã cấn + đảo có `V2ConfirmModal`). Không biết hóa đơn hay garage.
- Module `cashflow-vouchers-management`: API client, query/mutation, mục "Cấn trừ" trong drawer dòng tiền cạnh mục link (`CashflowManagementDrawer.invoices.tsx`), ẩn nút theo quyền, locale vi/en, dùng được ở 390px.

## File Excel đối chiếu

```mermaid
flowchart LR
  A["Tải file (tài khoản/sổ quỹ + khoảng ngày)"] --> B["Kế toán sửa trong Excel"] --> C["Upload: xem trước khác biệt"]
  C --> D{"Xác nhận từng thay đổi"} -->|Áp dụng| E["Ghi qua lõi cấn trừ + lệnh sửa nhãn"] --> F["Lịch sử: tải lại file, xem khác biệt, hoàn tác"]
```

**Mẫu file (cột cố định)**
- Sheet `Đối chiếu`, mỗi dòng là một cặp dòng tiền và hóa đơn; dòng tiền chưa cấn để trống phần hóa đơn. Cấn thêm hóa đơn cho cùng dòng tiền thì chép dòng (dropdown đi theo).
- Cột khóa (nền xám): Mã dòng tiền, Ngày, Diễn giải, Đối ứng, Thu, Chi, Đã cấn, Còn lại. Không bật sheet protection để còn chép/chèn dòng được; sửa cột khóa thì server báo lỗi dòng và không áp.
- Cột được sửa: Hóa đơn, Số tiền cấn trừ, Ghi chú cấn trừ, Đối tác, Phân loại, Mục đích, Chi nhánh, Ghi chú.

**Dropdown cài sẵn và khóa khớp dữ liệu**

| Cột | Nguồn dropdown (sheet tra cứu) | Khóa khớp khi upload |
| :-- | :-- | :-- |
| Hóa đơn | HĐ còn dư, **đúng chiều của dòng** (dòng thu chỉ thấy HĐ ra, dòng chi chỉ HĐ vào), xếp theo đối tác rồi ngày; nhãn `ký hiệu-số · đối tác · còn dư` | nhãn → `invoice_id` theo bảng ánh xạ lưu cùng lô |
| Đối tác | danh mục đối tác; nhãn `mã/MST · tên` | `partner_id` |
| Phân loại | danh mục phân loại của drawer | mã enum |
| Mục đích | **phụ thuộc Phân loại** (named range + `INDIRECT`) | mã enum |
| Chi nhánh | chi nhánh ERP trong phạm vi quyền | `branch_id` |
| Số tiền cấn trừ | validate số ≥ 0 | |

- Khớp bằng ID lưu ở server, không suy từ chữ hiển thị. Sheet ẩn chỉ giữ mã lô; ảnh chụp và bảng nhãn → ID nằm trong `finance_reconciliation_batches`, nên sửa sheet tra cứu không đổi được kết quả.
- HĐ phát hành sau khi tải (không có trong dropdown): gõ `ký hiệu-số`, khớp được duy nhất thì nhận, không thì báo lỗi. Giá trị dán đè bỏ qua validate vẫn bị server kiểm lại.
- Phạm vi HĐ trong dropdown: phát hành từ 12 tháng trước `date_from` đến 30 ngày sau `date_to`, cộng HĐ đang cấn trên các dòng xuất; tối đa 10.000, vượt thì báo thu hẹp khoảng ngày.
- Validate cài cho dòng dữ liệu và 500 dòng trống phía dưới.
- Phân loại/mục đích hiện chỉ khai ở web (`core/cashflow-vouchers/domain/value-objects/cashflowAttributes.ts`): thêm hằng tương ứng ở API kèm test so khớp giá trị.
- Bắt buộc chọn khoảng ngày; tối đa 5.000 dòng, file ≤ 10MB.

**Rà soát ba chiều: ảnh chụp lúc tải · file upload · số liệu hiện tại**
- Chỉ áp ô user đã đổi so với ảnh chụp. Ô không đổi thì không ghi đè số mới hơn trên hệ thống.
- Hệ thống đã đổi đúng ô đó sau khi tải: báo **xung đột**, mặc định không chọn.
- Loại thay đổi: thêm cấn trừ, đổi số cấn, gỡ cấn trừ, đổi nhãn; kèm lỗi theo dòng (HĐ không thấy, vượt dư, sai chiều, sửa cột khóa).
- Gỡ cấn trừ = xóa trống ô hóa đơn hoặc nhập 0. **Xóa cả dòng trong Excel thì bị bỏ qua**, tránh gỡ nhầm khi lọc hay cắt file.

**Xác nhận và áp dụng**
- Màn hình khác biệt hiện trước → sau, chọn từng thay đổi, rồi xác nhận.
- Một transaction, được hết hoặc không gì cả. Số liệu đổi giữa lúc xem trước và lúc áp thì trả 409, xem trước lại.
- Cấn trừ đi qua đúng lõi ở trên; nhãn đi qua logic của `cashflow-management-command.service.ts` (cho nhận `manager`). Không có đường ghi riêng cho file.

**Lưu file, lịch sử, hoàn tác**
- File tải ra và file upload lưu qua `file-attachments-management` (owner mới `NETOFF_RECONCILIATION`, thêm một `FileOwnerPolicyPort`), không xóa.
- Bảng `finance_reconciliation_batches`: loại (`EXPORT`/`UPLOAD`/`REVERT`), lô cha, tài khoản/sổ quỹ, khoảng ngày, file, ảnh chụp và danh sách thay đổi trước → sau (JSONB), trạng thái, người làm, thời điểm. `finance_netoff_allocations` thêm `batch_id`.
- Hoàn tác một lô đã áp: xem trước, xác nhận, đảo phân bổ và trả nhãn cũ. Mục nào đã bị sửa sau lô thì không đè, liệt kê để xử lý tay. Hoàn tác tạo lô `REVERT`, lịch sử giữ nguyên.

**Đặt code**
- `src/v2/core/reconciliation-file-core`: schema cột, ảnh chụp, engine so ba chiều (thuần), khung xem trước/áp/hoàn tác qua cổng. Dùng lại được cho công nợ và thu garage.
- Đọc và sinh file dùng `core/xlsx-core` (`AbstractXlsxImportService`, `readImportWorkbook`, `buildImportTemplate`; mở rộng thêm khóa cột).
- Route trong `netoff-flow-finance`: `POST reconciliation/export`, `POST reconciliation/preview`, `POST reconciliation/:id/apply`, `GET reconciliation/history`, `GET reconciliation/:id`, `POST reconciliation/:id/revert` (có `dryRun`). Quyền như cấn trừ; sửa nhãn cần thêm quyền sửa của nguồn.
- Web: `src/v2/core/reconciliation` (upload, bảng khác biệt có chọn, lịch sử), mở từ nút "Đối chiếu" trên trang dòng tiền.

## Chuẩn cấu trúc bắt buộc

**API (`/erp-api-structure`, Phần B)**
- Lõi ở `src/v2/core/<core>/`, sinh bằng `bun run plop api-core` (kiểu `orchestrator`); module sinh bằng plop rồi theo `references/v2-module.md`.
- Module `netoff-flow-finance`: `controllers/` (tách `netoff` và `reconciliation`), facade `netoff-flow-finance.service.ts`, `services/*-query` (chỉ đọc) và `*-command` (ghi), `adapters/`, `helpers/*.mapper.ts`, `dto/` vào và `*-response.dto.ts`, `entities/`.
- Route một chuỗi `@Controller('api/v2/netoff-flow-finance...')`; quyền bằng enum `ErpResource`/`ErpAction`; list trả `{ items, pagination }`; không trả entity ra ngoài; xóa mềm.
- Controller ≤ 300, service ≤ 500, mỗi class một constructor (Clean DI), spec cạnh file, đăng ký `app.module.ts`.
- Gate 0 trước entity/DTO. Cổng xong: `type:check`, jest, `scan-oversized-files.ts --strict`.

**Web (`/erp-ui-structure`, Phần B)**
- UI, rule, hook controller, locale dùng chung ở `v2/core/netoff` và `v2/core/reconciliation` (sinh bằng `bun run plop v2-core`, có `core.manifest.json`, barrel); module chỉ giữ API, cấu hình ghép core, page. Chiều `modules → core → shared`, core không import module, import qua barrel.
- 5 tầng Atomic, mỗi component một thư mục kebab-case (`index.ts`, `.type.ts`, `.hook.ts`); `.tsx`/`.hook.ts` ≤ 180 dòng; hook server dùng react-query.
- Chỉ dùng V2 atom và component sẵn: `V2StandardTable` (bảng khác biệt, lịch sử; skill `standardize-table`, `references/v2-table.md`), `V2StandardDrawer` + `V2DrawerRowList` (skill `standardize-drawer`, `references/v2-drawer.md`, mục chứng từ liên kết), `V2FileUpload`, `V2ConfirmModal`.
- Mobile-first: nút chạm ≥ 44px, input ≥ 16px, không tràn ngang ở 390px; tách `.desktop/.mobile` chỉ khi UX khác hẳn (bảng khác biệt → thẻ trên mobile).
- Key `v2.*` đủ vi/en cùng lúc; không `blue-*`; kiểm light và dark.
- Story cho mọi component mới có UI (kể cả drawer); test cho organism và luồng.
- Cổng xong: `check:ci`, `test`, grep audit của `/erp-ui-structure`.

## Task Breakdown
`C` = `erp-api/src/v2/core/netoff-flow-core`, `M` = `erp-api/src/v2/modules/netoff-flow-finance`, `W` = `erp-web/src/v2`. Spec cạnh file, mỗi task 1–2 file. Khung sinh bằng `bun run plop` (kiểu `orchestrator`).

**Phase 1: DB**
- 1.1.1 Gate 0 (chỉ đọc): schema, ràng buộc netoff, cặp trùng, số dòng đang cấn vượt. DoD: ghi số vào walkthrough.
- 1.1.2 Migration + entity `finance_netoff_allocations`. Verify: chạy trên `erp_demo` theo skill `db-migrate` (backup trước), up/down sạch.

**Phase 2: Lõi và API**
- 2.1.1 `C/contracts`. Verify: `bunx tsc --noEmit`
- 2.1.2 `C/engines/netoff-validation.engine.ts` + spec (mọi luật, gồm pool và `allOrNothing`).
- 2.1.3 `C/services/abstract-netoff-flow.service.ts` + contract spec hai adapter giả.
- 2.2.1 Adapter nguồn (dòng tiền V2) và đích (hóa đơn).
- 2.2.2 Adapter sổ V2 (idempotent, đảo).
- 2.2.3 `legacy-netoff-bridge.adapter.ts`: đồng bộ khi chạm + soi sang V1.
- 2.3.1 Service orchestrator + việc sau commit. 2.3.2 DTO + controller + quyền + audit, đăng ký `app.module.ts`. 2.3.3 Gợi ý.
- 2.4.1 Integration spec: cấn một phần, N-1, vượt dư bị chặn, gửi lại cùng khóa, đảo, V1 sửa/xóa rồi V2 đọc đúng, `erp_invoice_voucher_netoff` khớp sổ V2.
- 2.4.2 Script đối chiếu/migrate + spec phần phân loại.
- 2.4.3 Smoke `test/smoke/netoff-flow-finance.smoke.mjs` trên `erp_demo`, tự đảo dữ liệu thử.

**Phase 3: Web**
- 3.1.1 `W/core/netoff` (plop `v2-core`): type, helper tính dư, locale + test. 3.1.2 bảng phân bổ + story + test. 3.1.3 danh sách đã cấn + đảo + story + test.
- 3.2.1 API client + query/mutation ở module. 3.2.2 mục "Cấn trừ" trong drawer + test. 3.2.3 locale, quyền.

**Phase 4: File đối chiếu (sau khi Phase 2, 3 chạy đúng)**
- 4.1.1 Migration + entity `finance_reconciliation_batches`, cột `batch_id`. Verify như 1.1.2.
- 4.2.1 `reconciliation-file-core`: engine so ba chiều + spec (đổi, không đổi, xung đột, gỡ, xóa dòng bị bỏ qua).
- 4.2.2a Mở rộng `core/xlsx-core/import/template-builder.helper.ts` (tương thích ngược): dropdown theo vùng tra cứu và theo từng dòng, named range phụ thuộc, validate số; spec đọc lại `dataValidation`.
- 4.2.2b Hằng phân loại/mục đích ở API + test khớp web.
- 4.2.2c Schema cột, nguồn dropdown, bảng nhãn → ID, ảnh chụp, sinh file + spec đọc ngược (đúng chiều HĐ, mục đích theo phân loại).
- 4.2.3 Upload và xem trước. 4.2.4 Áp dụng (transaction, 409 khi lệch). 4.2.5 Hoàn tác.
- 4.2.6 Lưu file (owner policy) + lịch sử + controller + DTO.
- 4.2.7 Integration spec và smoke: tải → sửa → upload → áp → hoàn tác trả đúng số ban đầu.
- 4.3.1a `W/core/reconciliation`: khung core, type, locale. 4.3.1b upload (`V2FileUpload`). 4.3.1c bảng khác biệt `V2StandardTable` + mobile. Mỗi phần có story và test.
- 4.3.2 Lịch sử, tải lại file, hoàn tác (`V2ConfirmModal`). 4.3.3 Nút "Đối chiếu" trên trang, locale, quyền.

**Phase 5: QC**
- 5.1.1 `check:ci`, jest/vitest phạm vi chạm, `scan-oversized-files.ts --strict`, grep audit `/erp-ui-structure` (thẻ trần, `blue-*`, import V1, deep import, 180/250, i18n, story).
- 5.1.2 E2E `ai-test-*` trên `erp_demo` (desktop + 390×844): cấn 2 HĐ vào 1 dòng, đảo, kiểm công nợ V1 thấy đúng; tải file, kiểm dropdown có sẵn, sửa, upload, áp, hoàn tác; dọn dữ liệu thử.
- 5.1.3 Module skill hai repo, `/sync-agents`, walkthrough.
- 5.1.4 `/erp-local-changes-audit`, commit (API trước); chỉ push khi anh bảo.

## Verification
Jest `C` + `M` + `reconciliation-file-core`; smoke 2.4.3 và 4.2.7; script đối chiếu dry-run trên `erp_demo` không còn `AMOUNT_DIFF` sau các kịch bản; E2E 5.1.2; mở file thật bằng Excel/LibreOffice kiểm dropdown (phần anh xác nhận).

## Rủi ro
- **V1 vẫn ghi song song và không khóa** (đường gắn từ sao kê): còn khe tranh chấp hiếm. Script đối chiếu phát hiện được; hết hẳn khi V1 ngừng ghi.
- **Bút toán:** làm mới bút toán sau cấn trừ sẽ xóa và sinh lại như V1, có thể đè bút toán hạch toán tay của cùng dòng. Đợt này giữ đúng điều kiện của V1 và báo rõ trên UI khi dòng đã hạch toán.
- **Dữ liệu cũ đã cấn vượt** (nếu Gate 0 tìm thấy): V2 không tự sửa, chỉ chặn cấn thêm và liệt kê.

- **File cũ upload lại:** so ba chiều và khóa lạc quan chặn đè nhầm; file đã áp mà upload lại chỉ ra các thay đổi còn khác.

## Ngoài phạm vi
Sửa số tiền, ngày, diễn giải gốc hoặc tạo dòng tiền mới từ file đối chiếu (đã có import sao kê). Adapter garage và công nợ, đổi các đường đọc V1 sang sổ V2, hạch toán tay trên web, mở quyền ngoài admin, chạy trên production.

## Plane
Story KINDU-4343; task KINDU-4344..4354 (gộp theo nhóm X.Y); cycle 40af5bba (2028-07-03..14); module cashflow-vouchers.
