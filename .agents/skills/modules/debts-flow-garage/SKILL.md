---
name: debts-flow-garage
description: Orchestrator thu chi + công nợ garage v2 - ghi phiếu, phân bổ, đã thu của vụ việc và opex từ phiếu chi trong một transaction; độc lập với V1 từ 2026-12-16 (không mirror, không projector phiếu V1). Đọc trước khi sửa luồng ghi thu chi, phân bổ hoặc dựng lại sổ nợ.
---

# debts-flow-garage (src/v2/modules/debts-flow-garage)

Mẫu `procurement-process-garage`. Đăng ký ở `app.module.ts`. Plan: `.agents/plans/garage-cashflow-debts-ledger-v2`.

## 1. Route ghi
- `POST api/v2/cashflow-garage/vouchers`, `PATCH :id`, `POST :id/status`, `POST :id/cancel` (quyền DELETE). Bắt buộc header `Idempotency-Key` (≤ 100 ký tự), nhận `dryRun`, trả `FlowResult`:
  - `data` là dòng phiếu, có `direction` `IN`/`OUT` (`voucherType` chỉ còn là nhãn); null khi chạy thử mà phiếu vi phạm luật.
  - `balances` là các dòng `debts_garage` còn hiệu lực của mọi phiếu DV bị ảnh hưởng, đọc sau khi ghi (`helpers/garage-debt-balances.reader.ts`); `ref.type` = `DEBT_GARAGE`, `ref.code` = `<mã PDV> - <đối tượng>`; `adding` là phần phiếu này trừ thêm, âm khi trả lại.
  - Lỗi luật nhập phiếu là 400 `{ message, issues }`, mã `VOUCHER_RULE`; 404 và 409 ném thẳng, cả khi chạy thử.
  - `note` ở POST/PATCH phiếu là ghi chú của phiếu; ở `status`/`cancel` là lý do, lưu `extra_data.statusNote`.
- `POST api/v2/cashflow-garage/debts/allocations`, `POST debts/allocations/:id/reverse` (quyền `GARAGE_DEBTS:UPDATE`). Bắt buộc `Idempotency-Key`, nhận `dryRun`, `note`, trả `FlowResult`:
  - `data` là dòng sổ vừa ghi (đảo: dòng đảo); `balances` là đúng khoản nợ đó, `adding` âm khi đảo.
  - Vi phạm luật phân bổ (dòng hoa hồng, phiếu chưa PAID, phiếu 6.x, vượt số tiền phiếu, vượt số dư) là 400 mã `ALLOCATION_RULE`; chạy thử thì `data` null và `remaining` âm cho biết vượt bao nhiêu. Phân bổ đã đảo là 409.
  - Khóa trong sổ `debt_allocations_garage` có tiền tố `manual:` / `manual-reverse:`, nên cùng một khóa dùng cho phân bổ rồi đảo không đụng nhau. `note` chỉ nằm ở audit log, sổ không có cột ghi chú.
- `POST/DELETE api/v2/cashflow-garage/vouchers/:id/management-link` (controller `garage-management-link.controller.ts`, quyền `GARAGE_CASHFLOW:UPDATE`, AuditLog MANAGEMENT_LINK/UNLINK): gắn/gỡ phiếu garage với một dòng sao kê/sổ quỹ V2. Bắt buộc `Idempotency-Key`, trả `FlowResult`: `data` là dòng phiếu, `balances` là dòng tiền (`ref.type` = `CASHFLOW`, `used` là tiền các phiếu garage đang gắn). Vi phạm điều kiện gắn là 400 mã `MANAGEMENT_LINK_RULE`; phiếu đang gắn dòng khác 409; `note` chỉ nằm ở audit log.
  - Từ 2026-12-27 (KINDU-6514): gắn, gỡ cần thêm quyền đọc nguồn của dòng (`BANK_STATEMENTS` hoặc `CASH_STATEMENTS`), thiếu là 403. Kiểm ở controller (`GarageManagementCandidatesService.assertCanLink/assertCanUnlink`); `linkWithin` của luồng Excel và "Vì sao còn nợ" không đổi.
- `GET vouchers/:id/management-link` (`GARAGE_CASHFLOW:READ`): `{ linked, line, sources, suggestionCount, affectsPosting }`; `line` null khi không có quyền nguồn hoặc dòng đã xóa.
- `GET vouchers/:id/management-candidates?search&page&pageSize` (`GARAGE_CASHFLOW:UPDATE` + ít nhất một quyền nguồn): dòng cùng chiều, `isMatch` khi phần còn lại bằng số tiền phiếu, lệch tối đa 3 ngày, đúng nguồn theo hình thức và không phải chuyển nội bộ; `selectable` khi còn đủ tiền. `search` không cần dấu; số tiền phải đủ số; biển số, mã nhận cả dạng viết liền. SQL ở `helpers/garage-management-candidates.sql.ts`, `REMAINING` phải khớp `used_by_others` của `garage-management-link.sql.ts`. Chỉ đọc bảng V2.
- Smoke: `STATEMENT_LINK_SMOKE_WRITE=1 bun run test:smoke:garage-voucher-statement-link` (34 kiểm tra, có ghi, tự dọn).

## 2. Luồng
- `GarageDebtsFlowService` (`recordVoucher`, `updateVoucher`, `changeVoucherStatus`) và `GarageDebtAllocationFlowService` (`allocate`, `reverseAllocation`): mỗi lệnh một transaction (`AbstractFlow.run`, `core/flows/base`): ghi phiếu, phân bổ, opex (`syncOpexFromGarageVoucher`), dựng lại phải trả (`resyncPayable`) và đã thu, còn thu của vụ việc đồng bộ KGara (`cases-garage/helpers/case-collection.sync.ts`, khóa dòng vụ việc, giữ cột sửa đè; phiếu NATIVE lấy đã thu từ sổ nợ V2 qua `native-case-debt-sync`). Cổng sự kiện sau commit (`GarageDebtsFlowEventsService`) hiện không có nơi nghe, không gọi V1.
- `GarageVoucherAllocationService.syncForVoucher`: quy tắc V1 `voucherSettlesDebt` (thu trừ nợ trừ EXPECTED/CANCELLED; chi chỉ PAID và không opex/hoa hồng). Phiếu thu không chỉ định bên trả: BH nếu còn nợ INSURER, không thì KH. Phân bổ theo phiếu cho phép thu dư; phân bổ thủ công bị chặn (400) khi vượt, trừ khi gửi `allowOverpay`.
- Ghi nhiều phiếu một transaction (đối chiếu file): `runFlowTransaction` + `recordVoucherWithin`/`changeVoucherStatusWithin`; trả dòng phiếu, ném lỗi nghiệp vụ như cũ, không qua `issues`.
- Đổi số tiền/vụ việc = đảo phân bổ cũ rồi áp lại.
- Nhiều phiếu DV (KINDU-3125): `applyForVoucher` lặp `GarageVoucherCaseSplitService.sharesOf` và lập kế hoạch riêng từng phiếu DV (`planForCase` → `planVoucherAllocation` với số tiền của dòng chia, bên trả theo `payerType` của phiếu), gộp rồi áp theo `debtId` tăng dần; khóa idempotent không đổi. `recordVoucher`/`updateVoucher` kiểm chi nhánh mọi phiếu DV (`findOtherCases`), ghi dòng chia (`replace`), `resyncPayable` và `notify` cho mọi phiếu DV cũ và mới; `changeVoucherStatus` dùng `caseIdsOf`. Integration spec: `garage-debts-flow.splits.integration.spec.ts`.

## 3. Tách khỏi V1 (2026-12-16, plan `v2-standalone-garage`, KINDU-4905)
- V1 và V2 độc lập: phiếu nhập ở V1 chỉ ở `kgara_cashflow_vouchers`/`kgara_case_settlements`, phiếu nhập ở V2 chỉ ở bảng V2. Đã gỡ `LegacyKgaraMirrorService`, `legacy-voucher.mapper`, `LegacyProjectorService`, cổng `GARAGE_LEDGER_PROJECTOR` và mọi hook V1. `cashflow-garage` không import `KgaraApiCoreModule`.
- Biên duy nhất còn lại là sync KGara: `CaseProjectorService.projectCase` (cổng `GARAGE_CASE_PROJECTOR`) chiếu vụ việc rồi dựng lại sổ nợ qua cổng V2 `CASE_DEBTS_REFRESHER` (`GarageCaseDebtsRefresherService` → `GarageAllocationSyncService.syncCase`). Sửa cấu hình, hóa đơn liên kết của vụ việc cũng gọi cổng này.
- `GarageAllocationSyncService` (`services/garage-allocation-sync.service.ts`, trước là `legacy/legacy-allocation-sync.service.ts`) dựng nợ gốc theo vụ việc và phân bổ suy ra; nguồn phiếu đọc `cashflow_vouchers_garage` + dòng chia (`helpers/case-settlement-lines.reader.ts`). Khóa nguồn đổi từ id settlement V1 sang id phiếu/dòng chia nên vụ cũ đảo và áp lại phân bổ LEGACY một lần khi bị tính lại (số dư không đổi).
- Chi nhánh: phiếu ghi `branch_id` của vụ việc, không có vụ việc thì chi nhánh đang gửi hoặc NULL. Header `x-erp-branch-id` (id `branches_management`, `@CurrentBranchId()`) không bắt buộc; gửi thì lọc `branch_id` (`applyBranchScope`/`branchWhere`); sai UUID = 400. Hạn chế: đổi vụ việc của phiếu không cập nhật lại `branch_id`.
- Test chặn tái phạm: `cases-garage/legacy-source/legacy-boundary.spec.ts` (whitelist import `kgara-api-core` theo mục, cấm đọc 4 bảng nghiệp vụ V1).
- Chia phiếu thu LEGACY (2026-11-27): `GarageAllocationSyncService.syncCase` tính lại bộ phân bổ cần có mỗi lần (`helpers/case-allocation-plan.helper.ts` → `helpers/receipt.planner.ts`, tái dùng `planVoucherAllocation`). Thu theo thứ tự `transDate`, `createdAt`, `id`; dòng của bên trả trước (KH → CUSTOMER, BH → INSURER), phần còn lại sang dòng phải thu khác, chỉ khi mọi dòng đủ mới ghi dư vào dòng đầu. Sức chứa = nợ gốc − phân bổ NATIVE còn hiệu lực. Phân bổ LEGACY không còn khớp bị đảo (`legacy-reverse:<id>`), không xóa. Bất biến: Σ số dư dòng RECEIVABLE của vụ = còn phải thu theo phiếu V2. PAYMENT vào dòng SUPPLIER (trừ phần chuyển sang hoa hồng, mục dưới).
- Script (`scripts/`, env tường minh qua `load-script-env.ts`): `resync-garage-receivable-allocations.ts` (dry-run mặc định, `--apply` + `--confirm=<DB>` cho production; `--cases`, `--from`, `--all`). Production đã resync 12 vụ ngày 2026-11-27.
- Chuỗi script sửa hoa hồng KGara (`fix-garage-commission*`) và đối soát V1 ↔ V2 đã xóa ngày 2026-12-16 (KINDU-4924) vì đọc bảng V1. Production chưa chạy chuỗi này: nếu cần thì chạy từ commit trước đợt tách V1 (lấy từ git), không chạy lẫn với code mới.

- Đồng nhất v1/v2 (2026-11-28): `recordVoucher`, `updateVoucher`, `changeVoucherStatus` gọi luật phiếu dùng chung (skill `garage-cashflow`, mục "Luật phiếu theo loại") trước khi đổi dữ liệu; phiếu thu tự điền đối tác từ vụ việc. Từ 2026-12-16 V2 dùng bản quy tắc riêng ở `cashflow-garage/rules/` (V1 giữ bản gốc; đổi danh mục hay luật thì sửa cả hai nếu muốn giống nhau).
- `scripts/backfill-cashflow-vouchers-garage.ts` đã xóa 2026-12-16 (chưa từng `--apply`); lấy lại từ git khi làm migrate V1 → V2.
- Hoa hồng theo đơn trên sổ nợ (2026-11-30):
  - Phiếu chi thường (V2 và LEGACY) chỉ vào dòng `SUPPLIER`, trả dư vẫn nằm ở đó.
  - Phân bổ hoa hồng là dữ liệu suy ra, `syncCase` tính lại mỗi lần (`helpers/case-commission-plan.helper.ts`, đọc nguồn ở `helpers/case-commission.reader.ts`): phiếu chi `6.1`/`6.2` `PAID` của V2 (`cashflow_vouchers_garage`) và `commission_settlements_garage`. Khóa `legacy:hh:<phiếu>`, `legacy:out:<khoản>`, `legacy:wp:<khoản>`.
  - Trần mỗi loại giống số "đã chi" V2 (`legacy-case-commission.sql.ts`). `WITHIN_PAID` chuyển từ tiền chi thường (rút lần mới nhất) sang dòng hoa hồng, tổng đã trả không đổi; tiền chi thường LEGACY không đủ thì đảo phân bổ NATIVE của phiếu chi (`commission-release:<id>`) để chia lại. Phân bổ thủ công không gắn phiếu được giữ nguyên.
  - Không có dòng hoa hồng riêng thì `6.1`/`6.2`/`OUTSIDE` vào `SUPPLIER`. Phiếu chưa hoàn thành hoặc sửa đè chi phí ở V2: không tính. `6.3` và `12` không trừ dòng nào. Dòng hoa hồng bị VOID được đảo phân bổ cũ.
  - `GarageDebtsFlowService` gọi `syncCase` với mọi phiếu chi gắn vụ việc (cả vụ cũ khi đổi vụ), cùng transaction.
  - Phân bổ thủ công 409 khi dòng đích là `COMMISSION_*` hoặc phiếu có nội dung bắt buộc gắn phiếu dịch vụ (`6.1`–`6.3`, `12`).
  - `syncCase` đọc `commission_settlements_garage`: phải chạy migration trước khi deploy.

## 4. Kiểm thử và giới hạn
- Integration spec dùng DB giả (`testing/in-memory-ledger.testing.ts`): kiểm rollback, idempotent, parity V1; KHÔNG kiểm khóa dòng/đồng thời thật (cần smoke Phase 3.1.3).
- Chưa có test riêng cho hook `sync-case`.
- Trạng thái chạy chuỗi hoa hồng KGara: `erp_greenway_staging` đã chạy reclassify, cases, split (2026-11-30) và ledger, verify PASS (2026-12-01); còn `import` khi kế toán gửi danh sách kiểm. Production chưa chạy (runbook ở 4.4.2, duyệt riêng).

## Phải trả nhiều dòng NCC (2026-12-04, KINDU-2908)
- `helpers/supplier-payment.planner.ts`: `primarySupplierLine` (dòng `party_key ''`) thay mọi chỗ `find(SUPPLIER)` (hoa hồng không có dòng riêng rơi vào đây); `planSupplierPayments` chia tiền chi V1 theo thứ tự chi: vật tư kho trước, phần dư sang NCC gia công theo `party_key`; hết chỗ thì dư vào dòng gốc (thu dư). Sức chứa = nợ gốc − phân bổ NATIVE còn hiệu lực.
- `buildWantedLegacyAllocations` trừ `movedFromRegular` từ lần chi mới nhất rồi mới chia; khóa LEGACY có `debtId` nên một lần chi chia nhiều dòng không trùng khóa. Phân bổ cũ dồn ở dòng gốc được đảo (`legacy-reverse:`) và áp lại phần đúng.
- Script `resync-garage-payable-costs.ts --with-allocations`: chạy `GarageAllocationSyncService.syncCase`, so cả `party_key` (`payable-resync.diff.ts`, `LEDGER_DEBTS_SQL`), in tổng đã thu/đã trả trước-sau; lệch > 1đ thì không cho `--apply`. erp_demo 2026-12-04: 107 vụ đổi, tổng gốc và đã trả không đổi, chạy lại 0 vụ đổi, reconcile `MISMATCH 0`.
- Lọc phân bổ còn hiệu lực phải dùng `reversedAt: IsNull()` (TypeORM 0.3 bỏ qua `null` trong `where`). Trước 2026-12-04 `GarageVoucherAllocationService` viết `null as never` nên sửa số tiền phiếu không trừ lại nợ và hủy sau khi sửa báo 409. Fake DB `testing/in-memory-ledger.testing.ts` mô phỏng đúng ngữ nghĩa này (`null`/`undefined` bị bỏ qua, `IsNull()` mới lọc).
- QR và danh bạ (KINDU-3057): `recordVoucher`/`updateVoucher` ghép `resolveVoucherQrFields` vào phiếu rồi gọi `CashflowPartnerGarageService.upsertFromVoucher` (SAVEPOINT; sửa phiếu chỉ ghi danh bạ khi chữ ký đối tượng `partnerName|qrAccountNumber|qrBankBin` đổi). Spec dựng service với stub `partners = { upsertFromVoucher: jest.fn() }`.

## Dọn phiếu thu: gắn sao kê và cấn trừ HĐ (2026-12-07, KINDU-3516, KINDU-3522)
- Script (`debts-flow-garage/scripts/`, dry-run mặc định, `--apply --confirm=<DB>`, file revert `backups/garage-debts-cleanup/revert-*.json`):
  - `cancel-duplicate-garage-receipts.ts`: hủy phiếu thu/chi trùng qua `changeVoucherStatus`.
  - `link-garage-receipts-to-bank-and-invoices.ts`: `--set=t10|t8-10`, `--cases=<phiếu>[:<HĐ>]`. Ba chế độ trong `helpers/garage-bank-link.plan.ts`: `LINK_EXISTING` (phiếu `PAID`, chỉ gắn sao kê + cấn trừ; phiếu đã gắn thì chỉ còn `NETOFF`), `CONVERT_EXPECTED` (dự thu → `PAID` theo ngày sao kê), `SPLIT_EXPECTED` (giảm dự thu, tạo phiếu thu `PAID` theo bên trả). Danh sách duyệt nằm ở `helpers/garage-bank-link.targets*.ts`.
  - `fix-garage-receipt-payer.ts`: sửa bên trả/nội dung phiếu ghi sai KH/BH.
  - `rescale-garage-auto-receipt.ts`: thu nhỏ phiếu LEGACY tự sinh (Auto Forecast, ghi PAID quá số tiền thật) về phần có sao kê, đổi bên trả, gắn sao kê, rồi dựng lại phân bổ bằng `GarageAllocationSyncService.syncCase` (không qua `updateVoucher`). Có cờ `requireAuto: false` cho phiếu LEGACY nhập tay có settlement V1. Dry-run chạy trong transaction rồi ROLLBACK.
  - Dòng sao kê dùng chung nhiều HĐ: đặt `bankRowAmount` trong `LinkTarget` (số tiền cả dòng), `bankAmount` là phần của HĐ (`helpers/garage-bank-link.targets.t8-fix.ts`).
- Gắn sao kê bằng SQL phải đổi cả `kgara_case_settlements.source_channel` sang `ON_SYSTEM` (và bỏ `category` tiền mặt ngoài). Nếu để `OFF_SYSTEM_MANUAL`, màn hình phiếu dịch vụ vẫn vẽ thêm khoản "Thu ngoài ERP" trùng với dòng sao kê.
- Phiếu thu tự sinh (Auto Forecast) tự đánh `PAID` không có sao kê: thu về phần có sao kê, phần còn lại mở lại nợ chờ bằng chứng, không tự ghi thu ngoài.
- Gắn sao kê (SQL, một transaction): `cashflow_vouchers_garage` (trước 2026-12-16 kèm `kgara_cashflow_vouchers`, `kgara_case_settlements`); cấn trừ hóa đơn nằm ở sổ V2 `finance_netoff_allocations`. Phiếu chỉ gắn dòng tiền qua `cashflow_management_id`; mirror KGara không còn ghi id sao kê V1. DTO tạo/sửa phiếu không có trường sao kê nên không gắn được qua API.
- Chỉ gắn dòng tiền thật từ KH/BH; dòng "Chuyển vốn nội bộ" (TCB 111886 → BIDV 8680073168) là hai dòng cùng số tiền, bỏ dòng nội bộ.
- KHÔNG sửa phiếu LEGACY KGara (phân bổ `legacy:` có `voucher_id` null) qua `updateVoucher`: `reverseForVoucher` không đảo được phân bổ cũ, `syncForVoucher` áp thêm một bản nữa nên nợ bị tính trùng (đã gặp ở `PT-GARA-261020-381`, sửa bằng cách đảo phân bổ mới trùng). Chỉ đổi nội dung/bên trả khi phân bổ theo `voucher_id` hoặc phiếu `EXPECTED`.
- Bên trả xác định theo người chuyển tiền, không theo chữ "bảo hiểm" trong nội dung sao kê (khách trả mức khấu trừ thường ghi "thanh toan xe bao hiem"). Đã gắn nhầm BH ở `PT-GARA-261020-381` (2026-12-07), sửa dữ liệu 2026-12-08. Công nợ sai do ghi nhầm bên trả thì sửa dữ liệu, không đổi cách phân bổ.
- Sau mỗi lần apply: chạy lại dry-run (đã xong), chụp nợ phải thu trước/sau (`debts_garage` theo tiền tố `GR-PDV26MM`).
- `cases_garage.paid_amount`, `outstanding_amount` của phiếu KGara cập nhật trong transaction ghi phiếu V2 (`cases-garage/helpers/case-collection.sync.ts`); phiếu NATIVE theo sổ nợ V2.
- Chiết khấu đã trừ khỏi số phải thu thì không ghi thành phiếu thu. Đã gỡ 7.005.760 ở 7 phiếu DV (2026-12-08, KINDU-3816) bằng `fix-garage-discount-receipts.ts` (hủy hoặc giảm phiếu LEGACY, sửa cả settlement V1 và `kgara_cases`, `syncCase`, chiếu lại `cases_garage`). `GR-PDV2608-0035` sửa cả thu và chi (KINDU-3825). Rule nghiệp vụ: skill `erp-garage-debts`.

## Cấn trừ đợt 2 (HĐ ↔ sao kê phiếu garage 01–06/2026, KINDU-3940, 4017, 4037)
- Mục đích: cấn trừ đúng hóa đơn đầu ra của phiếu hoàn thành trước 07/2026 với sao kê (báo cáo thuế). Sổ nợ và PnL vẫn chỉ tính từ 07/2026 nên không đổi.
- Quy tắc: không cấn trừ vào HĐ trạng thái 4/6 (cấn vào HĐ thay thế); HĐ có mã `-WO-` không thuộc garage; không dùng sao kê vay vốn; sao kê tiền chi chỉ cấn HĐ mua vào.
- `scripts/fix-garage-invoice-netoffs.ts --set=main|wo|nongarage|cleanup` (danh sách: `helpers/garage-invoice-netoff-fix.targets.ts`, logic thuần `...plan.ts`): chỉ thêm/gỡ `erp_invoice_voucher_netoff`. Chạy lại bộ `cleanup` sẽ báo lỗi (gỡ đòi số tiền cũ), không ghi gì.
- Dòng ghi chú trên HĐ/sao kê (mỗi script chỉ thay dòng của mình): `[Cấn trừ đợt 2]` (nối HĐ ↔ sao kê ↔ phiếu, `link-garage-plan-b-records.ts`), `[Cấn trừ đợt 2 - 1080]` (HĐ 1.080.000 chưa có sao kê, `note-garage-deductible-1080.ts`), `[Cấn trừ đợt 2 - WO]`, `[Cấn trừ đợt 2 - tồn đọng]`. `rename-garage-netoff-markers.ts` đã đổi tên cũ `[PB-*]` sang tên này.
- `link-garage-copy-0026-receipts.ts`: chuyển dự thu tự sinh của 3 phiếu Copy GR-PDV2604-0026 (bảo hiểm, `exclude_from_debt`) thành phiếu thu BH `PAID` đúng số tiền HĐ, gắn sao kê, tạo `kgara_case_settlements` (`AUTO_NETOFF_INVOICE`, `ON_SYSTEM`) rồi `syncCase`. Phiếu thu nằm trong ERP là nguồn chính của V2; số "đã thu" tính từ settlement, không đọc số KGara.
- File revert (gitignore) trong `backups/garage-debts-cleanup/`: `revert-invoice-netoff-<set>-*.json` (mục DELETED của các file cũ nhất bị lồng một lớp mảng), `revert-rename-markers-*`, `revert-copy-0026-*`.
- Tồn đọng chưa xử lý: `C25TVN-148` (mua vào) cấn trừ 88.714.200 trên tổng 85.714.200, chờ kế toán đối chiếu.

## Gắn phiếu garage ↔ dòng tiền V2 (2026-12-10, KINDU-4043)
- `GarageVoucherManagementLinkService` (`AbstractFlow.run`): khóa phiếu (lõi `lock`) rồi dòng `cashflow_vouchers_management` `FOR UPDATE` (`helpers/garage-management-link.sql.ts`). Kiểm: phiếu chưa hủy, cùng chiều (RECEIPT ↔ dòng thu, PAYMENT ↔ dòng chi), cùng phạm vi chi nhánh; phiếu đã gắn dòng khác → 409; tổng phiếu garage còn hiệu lực trên một dòng ≤ số tiền dòng (sai số 0,5đ). `linkWithin`/`unlinkWithin` cho luồng đối chiếu, ném lỗi như cũ. Gắn lại đúng dòng cũ trả sớm (trước kiểm số tiền, vì có 4 dòng cũ đang vượt tổng 16.360.380đ).
- Ghi `cashflow_management_id` (không còn mirror sang V1). Gỡ: đưa về NULL, phiếu chưa gắn → 404. Phát `GARAGE_DEBTS_FLOW_EVENTS.voucherChanged` sau commit.
- Thay cho cách gắn sao kê bằng SQL ở các script mục "Dọn phiếu thu" (KINDU-3516/3522). Không ghi cấn trừ HĐ.
- Truy vết: `BANK_GARAGE_CASE_SQL` (`document-traceability-garage-case.helper.ts`) nhận cả phiếu gắn qua `cashflow_management_id`.

## Bất biến sao kê ↔ phiếu và dọn phiếu thừa (2026-12-11, KINDU-4109)
- `scripts/check-garage-bank-link-invariants.ts` (chỉ đọc, env tường minh, transaction READ ONLY): in `OVERLINK n` (tổng phiếu còn hiệu lực trên một dòng sao kê > số tiền dòng; thu so `credit_amount`, chi so `debit_amount`) và `ON_CANCELLED_CASE m` (phiếu PAID trên phiếu dịch vụ CANCELLED); exit 1 khi có vi phạm. SQL và hàm dựng báo cáo ở `helpers/garage-bank-link-invariants.sql.ts` (+ spec).
- `DUPLICATE_RECEIPT_TARGETS` thêm 3 phiếu thu thừa (`MIG-20260212-22607E`, `MIG-20260707-392671`, `MIG-20260721-102EE0`, tổng 11.296.800); production đã hủy 2026-12-11.
- `link-garage-receipts-to-bank-and-invoices.ts`: bộ `t12e` (Copy3 ACTR, HĐ 2168). `CONVERT_EXPECTED` gắn sao kê trước khi chuyển PAID (guard `garage-receipt-evidence.guard.ts`), gỡ lại nếu chuyển PAID lỗi.
- `DuplicateTarget.keepVoucherCode` tùy chọn; cờ `onCancelledCase: true` hủy phiếu PAID nằm trên phiếu dịch vụ CANCELLED không cần phiếu giữ (`VoucherRow.caseStatus`). Production đã hủy `PC-GARA-261207-130` (chi 173.020, `GR-PDV2608-0057`) ngày 2026-12-11; `ON_CANCELLED_CASE 0`.
- `scripts/unlink-garage-vouchers-from-management.ts` (dry-run mặc định, `--apply --confirm=<DB>`, file revert `revert-unlink-*.json`): gỡ liên kết sao kê/dòng tiền của phiếu trong `helpers/garage-unlink-management.targets.ts` qua `GarageVoucherManagementLinkService.unlink` (xóa `cashflow_management_id`, mirror KGara). Hàm thuần `planUnlinks` ở `helpers/garage-unlink-management.plan.ts` chỉ gỡ khi phiếu PAID đang gắn đúng dòng dự kiến. Production đã gỡ `PC-GARA-261020-978` (chi 2.950.000, `GR-PDV2609-0059`) khỏi dòng sao kê tiền về POS 28.273.380 ngày 2026-12-11; phiếu giữ PAID, công nợ không đổi; script kiểm ra `OVERLINK 0`, `ON_CANCELLED_CASE 0`.

## Chọn khoản nợ và ô Khác (2026-12-27, KINDU-6519)

- Migration `20261227100000-garage-voucher-debt-lines`: `cashflow_voucher_case_splits_garage.debt_lines` (jsonb) và `cashflow_vouchers_garage.other_note`, đều cho rỗng. Rỗng là tự chia như cũ. Tiền Khác = số tiền phiếu trừ tổng dòng chia, không lưu lặp.
- Lưu theo loại đối tượng và `partyKey`, không theo id dòng nợ, vì dòng nợ có thể VOID rồi dựng lại.
- `GET vouchers/case-debt-lines?caseId=&voucherId=` (`VoucherCaseDebtLinesService`, khai báo trước `vouchers/:id`): gốc, đã trả, còn nợ; có `voucherId` thì cộng lại phần phiếu đó đã trừ.
- Luật ở `helpers/voucher-debt-lines.rules.ts`: tổng khoản bằng số tiền dòng chia, đúng chiều, không trùng, không trộn hoa hồng với NCC, Khác phải có lý do. Chỉ bắt lý do khi client gửi `debtLines`.
- `planForCase` trừ đúng khoản đã chọn; khoản không còn thì phần đó tự chia. `planRegularRelease` không rút tiền khỏi phiếu đã chọn rõ khoản.
- Tạo, sửa phiếu nhận `managementVoucherId` (`helpers/voucher-management.writer.ts`) để gắn, đổi, gỡ dòng sao kê trong cùng transaction; điều kiện và quyền như `management-link`.
- Smoke: `DEBT_LINES_SMOKE_WRITE=1 bun run test:smoke:garage-voucher-debt-lines` (21 kiểm tra); `garage-voucher-statement-link` nay có 34.

### Thu dư, Chi dư và Khác theo phiếu dịch vụ (2026-12-28)

- Khoản khách, bảo hiểm, vật tư kho, NCC nhập quá còn nợ thì phải gửi `acceptOver: true`; thiếu thì 400 và không ghi gì. Hoa hồng không bao giờ được vượt. `assertDebtLines` kiểm trên bộ chia vừa gửi, không đọc lại từ DB vì cờ này không lưu.
- Migration `20261228100000-garage-voucher-case-other`: dòng chia có `other_amount`, `other_note` (bắt buộc khi số tiền lớn hơn 0). `amount` vẫn chỉ là phần trừ nợ và có thể bằng 0, nên câu SQL mới đọc bảng này phải bỏ dòng `amount = 0` khi tính nợ. `down` dừng nếu đã có dòng dùng `other_amount`.
- Khác chung = số tiền phiếu trừ tổng (`amount` + `other_amount`). Nội dung không trừ nợ không nhận Khác theo phiếu.
- Phiếu chi Đã duyệt, Đã chi: tổng `other_amount` ghi một dòng Giá vốn nhóm `CHI_NGOAI_PHIEU_DV` (`voucher-opex.sync.ts`), không trừ vào lãi từng xe. Phiếu thu không tự ghi doanh thu.
- Danh sách phiếu lọc `caseId` theo cả dòng chia, trả `caseShare` là phần của đúng phiếu dịch vụ đó.
- `overCollected` của phiếu dịch vụ tính trên cả phiếu (đã thu trừ tổng phải thu), nên khách trả dư mà bảo hiểm còn nợ thì cột Thu dư vẫn bằng 0. Dư theo từng bên đọc ở `GET cases-garage/:id/financial-summary` (`receivable.payers[].overCollected`).
- Smoke: `CASE_OTHER_SMOKE_WRITE=1 bun run test:smoke:garage-voucher-case-other` (24 kiểm tra).
