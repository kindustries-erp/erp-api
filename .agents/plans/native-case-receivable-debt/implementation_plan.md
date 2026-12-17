# Phiếu dịch vụ V2 Hoàn thành → tự ghi dòng phải thu khách: Kế hoạch triển khai (erp-api)

Khi KGara ngừng, chỉ còn phiếu dịch vụ tạo trên ERP V2 (`cases_garage.origin = NATIVE`). Phiếu V2 chuyển sang `COMPLETED` phải sinh dòng nợ phải thu (`debts_garage`, `RECEIVABLE / CUSTOMER`, kèm `INSURER` nếu có bảo hiểm trả), để trang Công nợ → Phải thu (`/cashflow-garage?tab=receivable`) có dữ liệu.

Trạng thái: **Đã duyệt (rev 3, 2026-12-15)**, đang thực thi
RequestFeedback: false
Track: T1 (mở rộng module V2 đang có)
Structure: /erp-api-structure
Consistency Check: đạt
Plane: Story KINDU-4773 (module `garage-native-case-debts`, Cycle 2026-12-15), task KINDU-4774…4783

### ✅ Quyết định đã chốt (2026-12-15)

| Câu | Chốt |
|---|---|
| Q1 | Dòng công nợ trong `debts_garage`, không tạo phiếu dự thu |
| Q2 | (a) CUSTOMER = `max(0, customerReceivableAmount − kgaraCommissionAmount)` |
| Q3 | Chỉ phải thu; phải trả để đợt sau |
| Q4 | **Không làm backfill** (bỏ Task 2.4.1) |
| Q5 | (a) Cùng transaction với lệnh ghi phiếu |
| Q6 | **Chặn sửa** báo giá/dòng khi phiếu đã `COMPLETED` và có phân bổ phiếu thu còn hiệu lực; không có phân bổ thì cho sửa và sync lại nợ |
| Q7 | Không có báo giá (`customerReceivableAmount = null`) thì **không tạo dòng nợ** |
| Q8 | Dùng `BH_CHUA_XAC_DINH` (V2 chưa lưu mã hãng BH riêng) |
| Q9 | Giữ nguyên |
Plan liên quan: `erp-web/.agents/plans/debt-group-party-receipts/implementation_plan.md` (màn hình hiển thị). Plan này nên làm trước.

## 🔎 Tiền lệ trên Plane

- KINDU-3614 · Done · `[garage-kgara-sync] 2.4.1`: tắt tự sinh **phiếu dự thu** khi phiếu Hoàn tất (anh chốt 2026-12-07). Code cũ giữ ở `src/kgara-api-core/services/garage-case-forecast.service.ts` (`AUTO_CREATE_EXPECTED_RECEIPT = false`, `createExpectedReceipt` có nhãn `@deprecated`).
- KINDU-3607 / 3615: luồng đồng bộ KGara, spec dự thu.
- Không có task nào về sinh công nợ cho phiếu tạo trên V2. **Quyết định đề xuất:** tạo mới và liên kết với KINDU-3614.

## 🧭 Hiện trạng (đã kiểm bằng code)

| Bước của phiếu V2 | Code hiện tại | Kết quả trên trang Công nợ |
|---|---|---|
| Tạo phiếu | `cases-garage/services/case-command.service.ts` `create()`: `origin = NATIVE`, `branchExternalId = null`, không ghi `kgara_cases` | Không có |
| Báo giá | `helpers/case-native-quote.helper.ts` `nativeQuoteColumns()`: lưu `customerReceivableAmount = totalWithTax − insurer`, `insurerReceivableAmount`, `kgaraCommissionAmount` (HH chung, chỉ khác 0 khi status = COMPLETED). Không có báo giá thì `customerReceivableAmount = null` | Không có |
| Phiếu thu gắn phiếu | `garage-debts-flow.service.ts` (`recordVoucher` dòng 120, `updateVoucher` dòng 166-175, `changeVoucherStatus` dòng 216) → `GarageVoucherAllocationService.applyForVoucher` → `planForCase()` → `GarageDebtLedgerProjector.projectCase()`. Projector không thấy `KgaraCase` nên `built = []`, và **void mọi dòng `source_type='CASE'` chưa VOID của case** (hôm nay chưa có dòng nào nên chưa lộ) | Không có |
| Chuyển COMPLETED | `case-command.service.ts` `updateStatus()` (chạy trong `runInOptionalTransaction(outer)`) đổi status, set `completedAt`, gọi `refreshAmounts` → `lines.recompute` (ghi lại cột báo giá, gồm HH chung). **Không gọi bước dựng sổ nợ** | Không có |
| Sửa cấu hình (`excludeFromDebt`…) | `case-config-command.service.ts`: `debtsStale = synced && …`, nên chỉ phiếu `KGARA_SYNC` mới gọi `refreshCaseDebts` | Không có |
| Hóa đơn liên kết | `case-linked-invoice-command.service.ts`: phiếu không phải `KGARA_SYNC` bị chặn ("Phiếu nhập tay chưa hỗ trợ hóa đơn liên kết") | Không áp dụng |
| Lượt đồng bộ KGara 30 phút | `kgara-api-core/kgara-sync.scheduler.ts` → `sync-case.service.ts` `projectCaseToLedger()`, chỉ áp dụng cho phiếu KGara | Không có |

Lý do gốc nằm ở `cashflow-garage/services/garage-debt-ledger.projector.ts` và `helpers/garage-debt-origin.builder.ts`:
- `buildCaseDebtOrigins` nhận dữ liệu `KgaraCase`;
- bắt buộc `c.branchExternalId`;
- điều kiện hoàn thành dựa trên `tinhTrangDichVu = 3`;
- **projector coi "không có `KgaraCase`" là "không còn nợ" và void hết.**

Ba điều đầu khiến phiếu V2 không sinh nợ. Điều thứ tư khiến mọi dòng nợ V2 ghi bằng đường khác **bị xóa** ngay khi có phiếu thu đi qua (xem mục Rủi ro chặn).

### 🔴 Rủi ro chặn: projector cũ void nợ của phiếu V2

Đường gọi: `syncForVoucher` → (chưa có phân bổ) `applyForVoucher` → `planForCase` → `projector.projectCase(caseId)` (`garage-voucher-allocation.service.ts:92`). Với phiếu NATIVE, `kgaraCase = null` → `built = []` → vòng `activeKeysOf` void hết.

Ví dụ: phiếu V2 **SC-001**, báo giá 10.000.000 (BH 6.000.000, KH 4.000.000).

1. **Chính luồng sync tự void.** PT-1 = 1.000.000 lập trước. Hoàn thành → upsert 2 dòng (BH 6tr, KH 4tr) → `syncForVoucher(PT-1)` → projector void cả 2 → PT-1 không phân bổ được. AC-1, AC-2, AC-3 hỏng.
2. **Thu tiền sau Hoàn thành.** Hoàn thành không có phiếu thu → 2 dòng đúng. Hôm sau lập PT-2 = 4.000.000 → `recordVoucher` → void cả 2. Xe biến khỏi tab Phải thu, mất luôn khoản BH 6tr.
3. **Đổi trạng thái phiếu thu** (Dự thu → Đã thu) qua `changeVoucherStatus`: như ví dụ 2.
4. **Sửa phiếu thu** qua `updateVoucher` (đảo rồi `syncForVoucher`): như ví dụ 2.
5. **Script vận hành** `resync-garage-payable-costs.ts`, `fix-garage-discount-receipts.ts`, `fix-garage-no-statement-receipts.ts` gọi `projectCase`: case V2 lẫn vào danh sách là bị void hàng loạt.

**Kết luận thiết kế:** không được giữ nguyên projector. Projector phải rẽ nhánh theo `cases_garage.origin` (Task 2.1.3).

## 📝 Spec

**Mục tiêu:** phiếu V2 chuyển sang `COMPLETED` thì ghi dòng phải thu khách (và bảo hiểm) vào `debts_garage`, trừ ngay các phiếu thu đã có, và giữ dòng nợ đúng qua mọi thao tác phiếu thu về sau.

**Phạm vi:**
- Dựng nợ gốc phải thu cho phiếu `NATIVE` từ `cases_garage`.
- `GarageDebtLedgerProjector.projectCase` rẽ nhánh: `NATIVE` dùng builder mới, `KGARA_SYNC` giữ đường cũ. Mọi đường gọi projector (phân bổ phiếu thu, `LegacyAllocationSyncService`, script) đều đúng với phiếu V2.
- Các thời điểm kích hoạt: vào hoặc rời `COMPLETED`, `CANCELLED`, xóa mềm, khôi phục (nếu có), sửa báo giá hoặc dòng khi đang `COMPLETED`, sửa khách / biển số / chi nhánh khi đang `COMPLETED`, bật hoặc tắt `excludeFromDebt` / `excludeFromReports`.
- Trừ nợ bằng các phiếu thu tạo trước khi phiếu Hoàn thành.
- Đảo phân bổ trước khi chuyển dòng nợ sang VOID, rồi áp lại phần của phiếu thu vào các case khác (phiếu thu chia nhiều case).
- Script backfill cho phiếu V2 đã COMPLETED.

**Ngoài phạm vi:**
- Phải trả (NCC, hoa hồng) của phiếu V2.
- Tạo phiếu dự thu.
- Gỡ luồng KGara.
- Thay đổi UI (thuộc plan web liên quan).
- Hóa đơn liên kết cho phiếu V2 (API đang chặn).

**Tiêu chí chấp nhận:**
- `AC-1`: phiếu V2 chuyển `COMPLETED` (ngày `completedAt` ≥ `GARAGE_DEBT_BASELINE_DATE` = 2026-07-01, `excludeFromDebt` và `excludeFromReports` đều false, chưa xóa) → có dòng `RECEIVABLE / CUSTOMER`. Nợ gốc tính theo công thức đã chốt (Q2), `branch_id = case.branchId`, `due_base_date = completedAt`, `case_id = case.id`, `license_plate` lấy từ phiếu. Phiếu không có báo giá: theo Q7.
- `AC-2`: `insurerReceivableAmount > 0` → có thêm dòng `RECEIVABLE / INSURER` bằng đúng số đó (chặn trên bằng tổng phải thu, như builder KGara).
- `AC-3`: phiếu thu gắn phiếu, trạng thái không phải Dự thu và không phải Hủy (`voucherSettlesDebt`), tạo **trước** khi Hoàn thành → được phân bổ vào dòng nợ ngay khi Hoàn thành; dòng nợ vẫn ACTIVE.
- `AC-4`: sửa báo giá khi đang `COMPLETED` → `original_amount` cập nhật, `balance_amount` tính lại. Báo giá giảm dưới số đã thu, hoặc tỷ lệ KH/BH đổi: xử lý theo Q6.
- `AC-5`: rời `COMPLETED`, chuyển `CANCELLED` hoặc xóa mềm → các phân bổ còn hiệu lực vào dòng nợ của case được đảo trước, sau đó dòng nợ chuyển `VOID`.
- `AC-6`: phiếu `KGARA_SYNC` vẫn đi đường cũ, số không đổi (so trước/sau trên cùng bộ case KGara).
- `AC-7`: gọi lại nhiều lần không sinh dòng nợ hay phân bổ trùng.
- `AC-8`: phiếu V2 đã `COMPLETED`, sau đó tạo, sửa hoặc đổi trạng thái phiếu thu (`recordVoucher`, `updateVoucher`, `changeVoucherStatus`) → dòng nợ **không bị VOID**, phiếu thu được trừ đúng bên trả (KH/BH).
- `AC-9`: phiếu thu chia cho nhiều case (`cashflow_voucher_case_splits_garage`), một case V2 rời `COMPLETED` → phân bổ của phiếu thu vào các case còn lại được giữ hoặc áp lại đúng số.
- `AC-10`: bật `excludeFromDebt` (hoặc `excludeFromReports`) trên phiếu V2 đã `COMPLETED` → dòng nợ VOID (đảo phân bổ trước); tắt lại → dòng nợ ACTIVE và phân bổ áp lại.
- `AC-11`: sửa khách, biển số hoặc chi nhánh của phiếu V2 đã `COMPLETED` → `party_code` / `party_name`, `license_plate`, `branch_id` của dòng nợ cập nhật theo.

| AC | Task | Verification |
|---|---|---|
| AC-1, AC-2 | 2.1.1, 2.1.2 | `bunx jest native-case-debt-origin` |
| AC-3, AC-6, AC-8 | 2.1.3 | `bunx jest garage-debt-ledger.projector` |
| AC-3, AC-5, AC-7, AC-9 | 2.2.1 | `bunx jest native-case-debt-sync` |
| AC-4, AC-5, AC-10, AC-11 | 2.3.1, 2.3.2, 2.3.3 | `bunx jest case-command`, `bunx jest case-line-command`, `bunx jest case-config-command` |
| AC-1…AC-11 | 4.1.1 | E2E trên local |

## ⚠️ User Review Required

- Thêm một đường ghi sổ nợ mới cho phiếu `NATIVE`. Phiếu KGara không đổi.
- **`GarageDebtLedgerProjector.projectCase` bị sửa** (rẽ nhánh theo `origin`). Hàm này được gọi từ phân bổ phiếu thu, `LegacyAllocationSyncService`, `LegacyProjectorService` và 3 script; nhánh KGara phải giữ nguyên kết quả (AC-6).
- `UpsertDebtOriginCommand.branchExternalId` đổi từ `string` thành `string | null`. Cột DB `debts_garage.branch_external_id` đã cho phép null, **không cần migration**.
- `case-config-command.service.ts`: `debtsStale` mở rộng cho phiếu V2 (hiện chỉ `synced`).
- Có script backfill ghi dữ liệu. Trên production phải dry-run trước, sau đó chạy `--apply --confirm=<tên DB>`.

## ❓ Open Questions

- [ ] **Q1** `[CẦN LÀM RÕ]` "Dòng thu tiền khách hàng" là **dòng công nợ phải thu** trong `debts_garage` (plan đang theo hướng này)? Hay là **phiếu dự thu** (phiếu thu trạng thái `EXPECTED`, giống Auto Forecast đã tắt ở KINDU-3614)? Nếu là phiếu dự thu thì phải làm lại phần thiết kế.
- [ ] **Q2** `[CẦN LÀM RÕ]` Nợ gốc dòng CUSTOMER tính theo cách nào?
  - (a) `max(0, customerReceivableAmount − kgaraCommissionAmount)`: giống KGara, vì HH chung là phần trừ cho khách (`garage-debt-origin.builder.ts`). **Đề xuất.**
  - (b) `customerReceivableAmount` nguyên giá trị.
- [ ] **Q3** Phải trả (NCC, hoa hồng) của phiếu V2 để sang đợt sau, đúng không?
- [ ] **Q4** Script backfill chạy trên production sau khi deploy?
- [ ] **Q5** `[CẦN LÀM RÕ]` Đồng bộ nợ chạy ở đâu?
  - (a) **Cùng transaction** với lệnh ghi phiếu (truyền `manager`), giống cách projector đang chạy trong transaction của người gọi. Không bao giờ có phiếu Hoàn thành mà thiếu dòng nợ; không vướng `runInOptionalTransaction(outer)`. Đổi lại, lỗi dựng nợ làm hủy cả lệnh đổi trạng thái. **Đề xuất.**
  - (b) Sau commit, lỗi chỉ log (như `refreshCaseDebts`). Phải xử lý trường hợp có `outer` (hoãn tới khi outer commit), và chấp nhận phiếu Hoàn thành thiếu dòng nợ cho tới lần sync sau hoặc backfill.
- [ ] **Q6** Sửa báo giá khi đã có phiếu thu:
  - Báo giá giảm dưới số đã thu: để `balance_amount` âm (trả thừa) hay chặn sửa?
  - Tỷ lệ KH/BH đổi: giữ phân bổ cũ (hành vi hiện tại của `syncForVoucher` khi `live > 0`), hay đảo rồi áp lại toàn bộ phiếu thu của case? **Đề xuất:** đảo rồi áp lại, để số dư từng bên đúng.
- [ ] **Q7** Phiếu V2 Hoàn thành mà không có báo giá (`customerReceivableAmount = null`): dòng CUSTOMER bằng 0 (vẫn tạo để còn chỗ trừ phiếu thu), hay lấy từ tổng tiền các dòng? **Đề xuất:** bằng 0.
- [ ] **Q8** Phiếu V2 có lưu hãng bảo hiểm không? Có thì `partyCode` dòng INSURER lấy mã thật thay cho `BH_CHUA_XAC_DINH`.
- [ ] **Q9** `voucherSettlesDebt` yêu cầu `v.caseId` khác null: phiếu thu chỉ gắn qua bảng chia (`caseId = null`) không được trừ nợ. Đây là chủ đích hay cần sửa trong plan này?

## 🏛️ Thiết kế kỹ thuật

### Luồng

```mermaid
graph LR
  A["CaseCommandService.updateStatus / update / softDelete<br/>CaseLineCommandService (sửa báo giá)<br/>CaseConfigCommandService (excludeFromDebt)"] -->|theo Q5| B[NativeCaseDebtSyncService.syncCase]
  P["Phiếu thu: recordVoucher / updateVoucher / changeVoucherStatus"] --> Q[GarageVoucherAllocationService.planForCase]
  Q --> J
  B --> J["GarageDebtLedgerProjector.projectCase"]
  J --> C{cases_garage.origin}
  C -->|NATIVE| D["buildNativeCaseDebtOrigins(case)"]
  C -->|KGARA_SYNC| X["buildCaseDebtOrigins(kgaraCase) như cũ"]
  D --> F[upsertOrigin / voidOrigin]
  X --> F
  B -->|trước khi void| R["reverseForVoucher cho phiếu thu có phân bổ vào dòng sắp void"]
  B -->|sau projector| G["syncForVoucher cho từng phiếu thu của case<br/>và phiếu thu vừa bị đảo"]
  G --> H[(debt_allocations_garage)]
  F --> L[(debts_garage)]
```

### Sửa projector: rẽ nhánh theo `origin` (Task 2.1.3)

`projectCase(manager, caseId)`:
1. Đọc `cases_garage` theo id (cột cần cho builder mới + `origin`, `branch_id`, `cost`, `kgara_commission_amount`, `overrides`; thay `v2CaseOf` hiện tại).
2. `origin = NATIVE` → `wanted = buildNativeCaseDebtOrigins(case)` gắn `branchId = case.branchId`. Không đọc `kgara_cases`, không gọi `resolveLegacyCasePayable`.
3. Ngược lại → nhánh KGara như hiện tại, kết quả không đổi.
4. Phần upsert và void theo `activeKeysOf` giữ nguyên, dùng chung cho hai nhánh.
5. Không có dòng `cases_garage` nhưng có `kgara_cases` → giữ hành vi cũ.

Giữ projector dưới ngưỡng kích thước: phần đọc case V2 tách ra helper (ví dụ `helpers/case-debt-source.reader.ts`) nếu file vượt ngưỡng.

### Builder mới: `buildNativeCaseDebtOrigins` (hàm thuần)

Đầu vào: `Pick<CaseGarage, id | origin | status | completedAt | isDeleted | excludeFromDebt | excludeFromReports | branchId | licensePlate | customerCode | customerName | customerReceivableAmount | insurerReceivableAmount | kgaraCommissionAmount>`.

- **Không đủ điều kiện** (trả `[]`): `origin !== NATIVE`, `status !== COMPLETED`, không có `completedAt`, đã xóa, bị đánh dấu loại khỏi công nợ hoặc báo cáo, hoặc `dateOnly(completedAt) < GARAGE_DEBT_BASELINE_DATE`.
- **Thông tin chung:** `sourceType = 'CASE'`, `sourceId = case.id`, `caseId = case.id`, `branchExternalId = null`, `branchId = case.branchId`, `licensePlate = trim(case.licensePlate) || null`, `dueBaseDate = dateOnly(completedAt)`, `origin = 'SYNC'`.
- **INSURER** (khi > 0): `partyCode = INSURER_UNKNOWN_CODE` (hoặc mã thật theo Q8), `originalAmount = min(insurerReceivableAmount, tổng phải thu)`.
- **CUSTOMER** (luôn có, để còn chỗ trừ phiếu thu): `partyCode = customerCode ?? ''`, `partyName = customerName`, `originalAmount` theo Q2; `customerReceivableAmount = null` theo Q7.
- Dùng chung hằng số với builder cũ (`INSURER_UNKNOWN_CODE`, `GARAGE_DEBT_BASELINE_DATE`) để cách tính hai bên không lệch nhau.
- **Phụ thuộc thứ tự:** `kgaraCommissionAmount` chỉ khác 0 khi status là COMPLETED và được ghi trong `refreshAmounts` → `lines.recompute`. Sync nợ phải chạy **sau** `refreshAmounts` của cùng lệnh.

### Service mới: `NativeCaseDebtSyncService.syncCase(manager, caseId, actorId)`

1. Đọc `cases_garage` theo id. Không có hoặc không phải `NATIVE` thì return.
2. `wanted = buildNativeCaseDebtOrigins(case)`; tính tập dòng nợ đang ACTIVE của case sẽ không còn trong `wanted`.
3. Với các dòng sắp void: lấy các `voucher_id` có phân bổ chưa đảo vào những dòng đó, gọi `reverseForVoucher` cho từng phiếu (sắp theo id).
   - Lý do: `AbstractDebtOriginService.voidOrigin` chỉ đổi status, **không đảo phân bổ**.
   - Lưu ý: `reverseForVoucher` đảo **mọi** phân bổ của phiếu thu, kể cả phần vào case khác.
4. Gọi `projector.projectCase(manager, caseId)` (nhánh NATIVE): upsert `wanted`, void phần còn lại.
5. `syncForVoucher` cho hợp các phiếu thu sau, sắp theo id:
   - phiếu thu của case (`cashflow_vouchers_garage.case_id = caseId` hoặc có dòng trong `cashflow_voucher_case_splits_garage`);
   - các phiếu thu vừa bị đảo ở bước 3 (để áp lại phần vào case khác, AC-9).
   `syncForVoucher` đã idempotent: chưa có phân bổ thì áp, đã có thì giữ.
6. Sửa báo giá khi đã có phân bổ: theo Q6 (đề xuất đảo rồi áp lại toàn bộ phiếu thu của case).

**Không** gọi `LegacyAllocationSyncService.syncCase` cho phiếu V2, vì hàm này kéo `kgara_case_settlements` và có thể đảo nhầm phân bổ. (Nếu đường khác lỡ gọi, projector đã rẽ nhánh nên không void; phần settlement KGara rỗng với phiếu V2 cần test xác nhận không đảo phân bổ V2.)

### Thời điểm kích hoạt

Chạy theo Q5 (đề xuất: cùng transaction, ngay sau `refreshAmounts`).

| Lệnh | Điều kiện gọi sync |
|---|---|
| `CaseCommandService.updateStatus` | trạng thái cũ hoặc mới là `COMPLETED`, hoặc mới là `CANCELLED` |
| `CaseCommandService.update` | phiếu đang `COMPLETED` và đổi khách, biển số, chi nhánh hoặc báo giá |
| `CaseCommandService.softDelete` | luôn (phiếu NATIVE) |
| Khôi phục phiếu (nếu có lệnh) | luôn |
| `CaseLineCommandService` (4 method transaction, dòng 32/50/65/88) | phiếu đang `COMPLETED`; kiểm từng method khi làm Task 2.3.2 và ghi rõ method nào đổi số tiền |
| `CaseConfigCommandService.applyInTransaction` | phiếu NATIVE và đổi một khóa trong `DEBT_KEYS` (`excludeFromDebt`, `excludeFromReports`) |

Nếu chọn Q5 (b): lấy provider qua `ModuleRef` như `refreshCaseDebts` trong `cases-garage/legacy-source/legacy-case-config.mirror.ts`, và khi có `outer` thì hoãn tới khi outer commit.

### Kích thước file

- `case-command.service.ts` đã 285 dòng: toàn bộ logic nằm trong service mới; command chỉ thêm lời gọi helper (tăng không quá 6 dòng).
- `garage-debt-ledger.projector.ts` (100 dòng): thêm nhánh NATIVE, phần đọc case tách helper nếu cần.

### Rollback

- **Code:** revert commit; luồng KGara không bị ảnh hưởng (nhánh KGara của projector giữ nguyên).
- **Dữ liệu:** dòng nợ sinh ra có `source_type='CASE'` và `source_id` là phiếu `NATIVE`. Script backfill ghi file revert vào `backups/garage-native-debts/` (danh sách debtId và allocationId). Muốn gỡ thì đảo phân bổ rồi chuyển các dòng đó sang VOID. **Lưu ý:** revert code mà không gỡ dữ liệu thì projector cũ sẽ void các dòng này ở lần phân bổ phiếu thu kế tiếp, nhưng không đảo phân bổ; vì vậy phải gỡ dữ liệu bằng script trước khi revert code.

### Bảo mật và đồng thời

- Lệnh của phiếu DV đi qua `findOwned`, nên đã kiểm chi nhánh. Lệnh từ phiếu thu đã kiểm chi nhánh ở `garage-debts-flow.service.ts` (`findCase`, `findOtherCases`).
- Thứ tự khóa (Q5 a): case (lệnh phiếu DV) → debt (`pessimistic_write` trong `upsertOrigin` và `settlement`) → voucher. Từ phía phiếu thu: voucher (`vouchers.lock`) → debt. Cần test đồng thời hai phía không deadlock, hoặc khóa debt theo `id` tăng dần ở cả hai đường như hiện tại.
- Chống tạo trùng: unique `UQ_debts_garage_origin` và idempotency key của phân bổ (`voucher:<id>:<debtId>:<round>`).

## 📋 Task Breakdown 3 cấp & DoD

### Phase 1: DB

- [x] **Task 1.1.1: Xác nhận không cần migration**
  - **Phân hệ**: `DB` | **Ưu tiên**: `P0`
  - **Files**: không sửa
  - **DoD**: `debts_garage.branch_external_id` cho phép null; unique `(source_type, source_id, direction, party_type, party_key)` tồn tại. Báo `SELECT current_database();`.
  - **Verification**: query chỉ đọc `information_schema.columns` và `pg_indexes`.

### Phase 2: API

- [x] **Task 2.1.1: Cho phép `branchExternalId` null trong cổng sinh nợ**
  - **Phân hệ**: `API` | **Ưu tiên**: `P0`
  - **Files**: `[MODIFY]` [debt-origin.port.ts](erp/erp-api/src/v2/core/debts-core/contracts/debt-origin.port.ts)
  - **DoD**: `branchExternalId: string | null`; mọi chỗ đang gọi vẫn compile.
  - **Verification**: `bunx tsc --noEmit -p tsconfig.json`

- [x] **Task 2.1.2: Builder nợ gốc cho phiếu V2**
  - **Phân hệ**: `API` | **Ưu tiên**: `P0`
  - **Files**: `[NEW]` `src/v2/modules/cashflow-garage/helpers/native-case-debt-origin.builder.ts`, `[NEW]` `native-case-debt-origin.builder.spec.ts`
  - **DoD**: spec phủ: không COMPLETED, thiếu `completedAt`, trước mốc 2026-07-01, bị đánh dấu loại trừ, đã xóa, không có BH, có BH, HH chung (theo Q2), BH bằng tổng, BH lớn hơn tổng (chặn trên), không có báo giá (theo Q7).
  - **Verification**: `bunx jest native-case-debt-origin`

- [x] **Task 2.1.3: Projector rẽ nhánh theo `origin` (sửa lỗi chặn)**
  - **Phân hệ**: `API` | **Ưu tiên**: `P0`
  - **Files**: `[MODIFY]` `src/v2/modules/cashflow-garage/services/garage-debt-ledger.projector.ts` (+ spec), `[NEW]` helper đọc case nếu file vượt ngưỡng
  - **DoD**:
    - Phiếu NATIVE COMPLETED: `projectCase` upsert đúng dòng theo builder mới, **không void**.
    - Phiếu NATIVE rời COMPLETED / bị loại trừ / xóa: void đúng các dòng.
    - Phiếu KGARA_SYNC: kết quả giống hệt trước khi sửa (test so khớp với dữ liệu mẫu hiện có).
    - Ví dụ 1 và 2 trong mục Rủi ro chặn chạy thành test: dòng nợ còn ACTIVE, phiếu thu trừ đúng.
  - **Verification**: `bunx jest garage-debt-ledger.projector`, `bunx jest garage-voucher-allocation`

- [x] **Task 2.2.1: Service đồng bộ nợ cho phiếu V2**
  - **Phân hệ**: `API` | **Ưu tiên**: `P0`
  - **Files**: `[NEW]` `src/v2/modules/cashflow-garage/services/native-case-debt-sync.service.ts` (+ spec), `[MODIFY]` `cashflow-garage.module.ts` (providers, exports)
  - **DoD**: upsert/void đúng qua projector; đảo phân bổ trước khi void; áp lại phiếu thu bị đảo vào case khác (AC-9); trừ nợ cho phiếu thu có sẵn; bỏ qua `KGARA_SYNC`; gọi 2 lần không sinh trùng; xử lý sửa báo giá theo Q6. Test dùng `testing/in-memory-ledger.testing.ts` nếu dùng được.
  - **Verification**: `bunx jest native-case-debt-sync`

- [x] **Task 2.3.1: Gọi đồng bộ nợ khi đổi trạng thái, sửa hoặc xóa phiếu**
  - **Phân hệ**: `API` | **Ưu tiên**: `P0`
  - **Files**: `[MODIFY]` [case-command.service.ts](erp/erp-api/src/v2/modules/cases-garage/services/case-command.service.ts), `[NEW]` helper gọi sync, ví dụ `cases-garage/helpers/native-case-debt.notify.ts`
  - **DoD**: `updateStatus` (vào/rời COMPLETED, CANCELLED), `update` (đổi khách, biển số, chi nhánh, báo giá khi COMPLETED), `softDelete` và khôi phục (nếu có) đều gọi sync theo Q5, sau `refreshAmounts`. Command tăng không quá 6 dòng.
  - **Verification**: `bunx jest case-command`

- [x] **Task 2.3.2: Gọi đồng bộ nợ khi sửa báo giá hoặc dòng của phiếu đã Hoàn thành**
  - **Phân hệ**: `API` | **Ưu tiên**: `P1`
  - **Files**: `[MODIFY]` [case-line-command.service.ts](erp/erp-api/src/v2/modules/cases-garage/services/case-line-command.service.ts)
  - **DoD**: liệt kê method nào trong 4 method transaction làm đổi số tiền; các method đó gọi sync khi phiếu đang COMPLETED; nợ gốc cập nhật.
  - **Verification**: `bunx jest case-line-command`

- [x] **Task 2.3.3: Làm lại công nợ khi bật/tắt loại trừ trên phiếu V2**
  - **Phân hệ**: `API` | **Ưu tiên**: `P1`
  - **Files**: `[MODIFY]` `src/v2/modules/cases-garage/services/case-config-command.service.ts`
  - **DoD**: phiếu NATIVE đổi khóa trong `DEBT_KEYS` thì gọi sync (AC-10); phiếu KGARA_SYNC giữ đường `refreshCaseDebts` cũ.
  - **Verification**: `bunx jest case-config-command`

- [~] **Task 2.4.1 (bỏ theo Q4): Script backfill phiếu V2 đã Hoàn thành**
  - **Phân hệ**: `API` | **Ưu tiên**: `P1`
  - **Files**: `[NEW]` `src/v2/modules/cashflow-garage/scripts/backfill-native-case-debts.ts`
  - **DoD**: mặc định dry-run (transaction rồi ROLLBACK, in bảng trước/sau: số phiếu NATIVE đủ điều kiện, tổng nợ gốc KH/BH, số phân bổ dự kiến); ghi thật bằng `--apply --confirm=<DB>`; dùng `resolveScriptEnv` / `getWriteGuard`; ghi file revert. Chỉ chạy sau khi Task 2.1.3 đã deploy.
  - **Verification**: dry-run trên DB local, báo `current_database()`.

### Phase 3: UI

- Không đổi UI trong plan này. Trang Công nợ đọc `debts_garage`; phần gộp theo xe join `cases_garage` theo `case_id`, đã chạy được với phiếu V2. Phần hiển thị KH/BH và danh sách phiếu thu nằm ở plan web liên quan.

### Phase 4: QC

- [ ] **Task 4.1.1: E2E luồng phiếu V2 → công nợ**
  - **Phân hệ**: `QC` | **Ưu tiên**: `P0`
  - **DoD**: trên local:
    1. Tạo phiếu V2 có báo giá (có BH) → tạo phiếu thu trước → Hoàn thành → tab Phải thu có xe với KH/BH và số đã thu đúng.
    2. Tạo thêm phiếu thu sau Hoàn thành, rồi đổi trạng thái phiếu thu → xe vẫn còn trên tab Phải thu, số đã thu cộng đúng (AC-8).
    3. Bật `excludeFromDebt` → xe biến mất; tắt lại → xe hiện lại với số đã thu đúng (AC-10).
    4. Rời Hoàn thành → dòng biến mất và phân bổ bị đảo.
    Ghi kết quả vào skill `erp-e2e-playwright` (web) hoặc `erp-e2e-api-smoke` (api).
  - **Verification**: script E2E, kết quả PASS/FAIL của lần chạy hiện tại.

- [ ] **Task 4.2.1: Knowledge sync và Final Gate**
  - **DoD**: cập nhật Module Skill `cashflow-garage` và `cases-garage` của erp-api (ghi rõ projector rẽ nhánh theo `origin`); commit → `git pull --rebase github-industries erp-master` → push → CI xanh.

## Kiểm tra chéo

- Mỗi AC đều có task và có verification (xem bảng Spec).
- Q1, Q2, Q5 ảnh hưởng thiết kế, phải chốt trước khi làm. Q6, Q7 ảnh hưởng DoD của Task 2.1.2 và 2.2.1.
- Task 2.1.3 phải xong trước 2.2.1 và trước backfill; nếu không, mọi dòng nợ V2 sẽ bị void ở lần phân bổ phiếu thu kế tiếp.
- Không mâu thuẫn với thứ tự `DB → API → UI → QC`, giới hạn kích thước file, soft delete, và quy tắc báo DB trước khi ghi.

## ⏸️ Session Checkpoint

- **Active Task**: `None`
- **Tiến độ chi tiết**: Chưa bắt đầu; plan rev 2 chờ review và chờ `OK`.
- **Hành động tiếp theo khi Resume**: chốt Q1–Q9 (ưu tiên Q1, Q2, Q5), hỏi tạo Plane, rồi bắt đầu Task 1.1.1.

## Session Checkpoint (2026-12-15)

- Xong 1.1.1 → 2.3.3 (Plane KINDU-4774…4781 Done). 4.2.1 In Progress: đã cập nhật skill `debts-garage`, `cases-garage`; còn commit/push (chờ anh yêu cầu) và CI.
- 4.1.1 E2E chưa chạy: `.env` trỏ DB `erp_greenway_staging`, E2E sẽ ghi dữ liệu (công nợ, phân bổ) → chờ anh xác nhận DB.
- Bằng chứng: `tsc --noEmit` PASS; eslint sạch; `jest src/v2/modules/cases-garage src/v2/modules/cashflow-garage` 224 suite, 1570 test PASS.
- Thiết kế gọi: token `NATIVE_CASE_DEBT_SYNC` (`cases-garage/helpers/native-case-debt.notify.ts`), provider `useExisting: NativeCaseDebtSyncService` ở `cashflow-garage.module.ts`; lỗi sync ném ra → rollback lệnh ghi phiếu DV.
