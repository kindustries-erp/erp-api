---
name: debts-flow-garage
description: Orchestrator thu chi + công nợ garage v2 - ghi phiếu và phân bổ trong một transaction, mirror sang bảng V1 cùng UUID, projector chiếu thay đổi V1 sang sổ nợ v2. Đọc trước khi sửa luồng ghi thu chi, phân bổ, mirror hoặc hook V1.
---

# debts-flow-garage (src/v2/modules/debts-flow-garage)

Mẫu `procurement-flow-garage`. Đăng ký ở `app.module.ts`. Plan: `.agents/plans/garage-cashflow-debts-ledger-v2`.

## 1. Route ghi
- `POST/PATCH api/v2/cashflow-vouchers-garage`, `PATCH :id/status`, `DELETE :id/cancel` (quyền DELETE).
- `POST api/v2/debts-garage/allocations`, `POST allocations/:id/reverse`. Bắt buộc header `Idempotency-Key`.

## 2. Luồng
- `GarageDebtsFlowService` (`recordVoucher`, `updateVoucher`, `changeVoucherStatus`) và `GarageDebtAllocationFlowService` (`allocate`, `reverseAllocation`): mỗi lệnh một transaction (`runInTransaction`); sự kiện (hub V1 `handleCaseReceiptChanged`) chỉ chạy sau commit.
- `GarageVoucherAllocationService.syncForVoucher`: quy tắc V1 `voucherSettlesDebt` (thu trừ nợ trừ EXPECTED/CANCELLED; chi chỉ PAID và không opex/hoa hồng). Phiếu thu không chỉ định bên trả: BH nếu còn nợ INSURER, không thì KH. Phân bổ theo phiếu cho phép thu dư; phân bổ thủ công 409 khi vượt.
- Đổi số tiền/vụ việc = đảo phân bổ cũ rồi áp lại.

## 3. Cầu nối V1 (`legacy/`)
- `LegacyKgaraMirrorService` (v2 → V1, cùng transaction, cùng UUID): phiếu `kgara_cashflow_vouchers`, settlement, opex qua hub, `tien_da_thanh_toan`/`tien_con_phai_thanh_toan` của vụ việc (công thức giống `_recalculateCaseDebt`, gỡ khi báo cáo chuyển v2). Phân bổ thủ công → settlement `OFF_SYSTEM_MANUAL`.
- `LegacyProjectorService` + `LegacyAllocationSyncService` (V1 → v2, transaction riêng, idempotent) cài `GarageLedgerProjectorPort`, token `GARAGE_LEDGER_PROJECTOR` (`kgara-api-core/hub/ledger-projector.port.ts`). Settlement V1 → phân bổ `origin=LEGACY` (khóa `legacy:<settlementId>:<debtId>:<amount>:<n>`); không đụng phân bổ NATIVE. Phiếu `payment_status` trống được chiếu thành `PAID`. Chi nhánh lấy từ vụ việc (`branch_external_id` và `branch_id` ERP qua `cases_garage`), phiếu không vụ việc dùng env `GARAGE_DEFAULT_BRANCH_EXTERNAL_ID` (thiếu thì `branch_external_id` là NULL, vẫn chiếu). Controller nhận header `x-erp-branch-id` (id `branches_management`, decorator `@ErpBranchId()` ở `@/v2/core/branches-core`) KHÔNG bắt buộc: không gửi = mọi chi nhánh; gửi thì lọc `branch_id` (helper `applyBranchScope`/`branchWhere`); sai UUID = 400; phiếu thu chi ghi `branch_id` của vụ việc, không có vụ việc thì chi nhánh đang gửi hoặc NULL. Hạn chế: đổi vụ việc của phiếu không cập nhật lại `branch_id`.
- Chia phiếu thu LEGACY (2026-11-27): `LegacyAllocationSyncService.syncCase` tính lại bộ phân bổ cần có mỗi lần (`legacy/legacy-allocation-plan.helper.ts` → `helpers/legacy-receipt.planner.ts`, tái dùng `planVoucherAllocation`). Thu theo thứ tự `transDate`, `createdAt`, `id`; dòng của bên trả trước (KH → CUSTOMER, BH → INSURER), phần còn lại sang dòng phải thu khác, chỉ khi mọi dòng đủ mới ghi dư vào dòng đầu. Sức chứa = nợ gốc − phân bổ NATIVE còn hiệu lực. Phân bổ LEGACY không còn khớp bị đảo (`legacy-reverse:<id>`), không xóa. Bất biến: Σ số dư dòng RECEIVABLE của vụ = `kgara_cases.tien_con_phai_thanh_toan`. PAYMENT vào dòng SUPPLIER (trừ phần chuyển sang hoa hồng, mục dưới).
- Script (`scripts/`, env tường minh qua `load-script-env.ts`): `resync-garage-receivable-allocations.ts` (dry-run mặc định, `--apply` + `--confirm=<DB>` cho production; `--cases`, `--from`, `--all`) và `reconcile-garage-debts-ledger.ts` (chỉ đọc, so V1 ↔ v2 ↔ sổ nợ theo vụ; `MISMATCH n` = sổ nợ ≠ v2, `UNEXPLAINED m` = V1 ≠ v2 ngoài nguyên nhân đã biết (chiết khấu TK521, chi phí sửa đè v2, hệ quả của chênh chi phí; `helpers/garage-debts-reconcile.classify.ts`); exit 1 khi n hoặc m > 0; SQL ở `helpers/garage-debts-reconcile.sql.ts`). Từ 2026-11-30 (4.1.1 hoa hồng KGara) mới tách hai số này; trước đó `MISMATCH` gộp cả lệch V1. Production đã resync 12 vụ ngày 2026-11-27, đối soát `MISMATCH 0`.
- Chuỗi sửa hoa hồng KGara (plan `garage-kgara-commission`, 4.5.x): một cửa `scripts/fix-garage-commission.sh <file env> <bước> [cờ]`, các bước `preflight`, `backup` (`pg_dump -Fc` + `pg_restore -l`), `migrate` (runner trên đúng file env), `reclassify` (phiếu chi → 6.1/6.2/6.3/`12`, `--restore`), `cases`/`cases-restore`, `split` (D12, `commission_settlements_garage` `AUTO_SPLIT`, xuất danh sách kiểm `.xlsx`), `import` (file kế toán, `ACCOUNTANT_LIST`), `revert --batch=`, `ledger` (`LegacyAllocationSyncService.syncCase` từng vụ, lưu `ledger-old-rows-<db>.json`), `ledger-restore` (chỉ vụ còn đúng hash sau ledger), `verify` (hoa hồng + `check-cases-garage-invariants.ts` + đối soát). Mặc định dry-run; ghi cần `--apply --confirm=<tên DB>` ở mọi DB và các `--expect-*` từ dry-run. Thứ tự: reclassify → cases → split → import → ledger → verify (ledger trước split làm vụ tự tách hiện còn nợ hoa hồng). Lõi thuần và spec ở `helpers/legacy-commission-*.ts`, `helpers/fix-garage-commission.*.ts`. Kết quả mặc định ghi vào `backups/garage-commission/` (gitignored).
- Hook V1 (gọi sau commit, lỗi chỉ log): `garage-cashflow-transaction.service.ts`, `kgara-case-financial.controller.ts`, `sync-case.service.ts`.

- Đồng nhất v1/v2 (2026-11-28): `recordVoucher`, `updateVoucher`, `changeVoucherStatus` gọi luật phiếu dùng chung (skill `garage-cashflow`, mục "Luật phiếu theo loại") trước khi đổi dữ liệu; phiếu thu tự điền đối tác từ vụ việc; xóa field ở v2 thì mirror xóa ở V1 và settlement.
- `scripts/backfill-cashflow-vouchers-garage.ts`: nạp bù phiếu V1 thiếu hoặc lệch sang v2. Env tường minh; mặc định dry-run trong transaction READ ONLY; `--apply` (production thêm `--confirm=<DB>`) gọi `projectVoucher` từng phiếu và dựng lại sổ nợ, phân bổ LEGACY của vụ việc. Dry-run 2026-11-28: staging cần chiếu 790, production 791, không lệch trường. Chưa `--apply`; cần chủ hệ thống đồng ý.
- Hoa hồng theo đơn trên sổ nợ (2026-11-30):
  - Phiếu chi thường (V2 và LEGACY) chỉ vào dòng `SUPPLIER`, trả dư vẫn nằm ở đó.
  - Phân bổ hoa hồng là dữ liệu suy ra, `syncCase` tính lại mỗi lần (`legacy/legacy-commission-plan.helper.ts`, đọc nguồn ở `legacy-commission.reader.ts`): phiếu chi `6.1`/`6.2` `PAID` trong `kgara_cashflow_vouchers` (có cả phiếu V2 nhờ mirror) và `commission_settlements_garage`. Khóa `legacy:hh:<phiếu>`, `legacy:out:<khoản>`, `legacy:wp:<khoản>`.
  - Trần mỗi loại giống số "đã chi" V2 (`legacy-case-commission.sql.ts`). `WITHIN_PAID` chuyển từ tiền chi thường (rút lần mới nhất) sang dòng hoa hồng, tổng đã trả không đổi; tiền chi thường LEGACY không đủ thì đảo phân bổ NATIVE của phiếu chi (`commission-release:<id>`) để chia lại. Phân bổ thủ công không gắn phiếu được giữ nguyên.
  - Không có dòng hoa hồng riêng thì `6.1`/`6.2`/`OUTSIDE` vào `SUPPLIER`. Phiếu chưa hoàn thành hoặc sửa đè chi phí ở V2: không tính. `6.3` và `12` không trừ dòng nào. Dòng hoa hồng bị VOID được đảo phân bổ cũ.
  - `GarageDebtsFlowService` gọi `syncCase` sau mirror với mọi phiếu chi gắn vụ việc (cả vụ cũ khi đổi vụ), cùng transaction.
  - Phân bổ thủ công 409 khi dòng đích là `COMMISSION_*` hoặc phiếu có nội dung bắt buộc gắn phiếu dịch vụ (`6.1`–`6.3`, `12`).
  - `syncCase` đọc `commission_settlements_garage`: phải chạy migration trước khi deploy.

## 4. Kiểm thử và giới hạn
- Integration spec dùng DB giả (`testing/in-memory-ledger.testing.ts`): kiểm rollback, idempotent, parity V1; KHÔNG kiểm khóa dòng/đồng thời thật (cần smoke Phase 3.1.3).
- Chưa có test riêng cho hook `sync-case`.
- Trạng thái chạy chuỗi hoa hồng KGara: `erp_greenway_staging` đã chạy reclassify, cases, split (2026-11-30) và ledger, verify PASS (2026-12-01); còn `import` khi kế toán gửi danh sách kiểm. Production chưa chạy (runbook ở 4.4.2, duyệt riêng).

## Phải trả nhiều dòng NCC (2026-12-04, KINDU-2908)
- `legacy/legacy-supplier-payment.planner.ts`: `primarySupplierLine` (dòng `party_key ''`) thay mọi chỗ `find(SUPPLIER)` (hoa hồng không có dòng riêng rơi vào đây); `planSupplierPayments` chia tiền chi V1 theo thứ tự chi: vật tư kho trước, phần dư sang NCC gia công theo `party_key`; hết chỗ thì dư vào dòng gốc (thu dư). Sức chứa = nợ gốc − phân bổ NATIVE còn hiệu lực.
- `buildWantedLegacyAllocations` trừ `movedFromRegular` từ lần chi mới nhất rồi mới chia; khóa LEGACY có `debtId` nên một lần chi chia nhiều dòng không trùng khóa. Phân bổ cũ dồn ở dòng gốc được đảo (`legacy-reverse:`) và áp lại phần đúng.
- Script `resync-garage-payable-costs.ts --with-allocations`: chạy `LegacyAllocationSyncService.syncCase`, so cả `party_key` (`payable-resync.diff.ts`, `LEDGER_DEBTS_SQL`), in tổng đã thu/đã trả trước-sau; lệch > 1đ thì không cho `--apply`. erp_demo 2026-12-04: 107 vụ đổi, tổng gốc và đã trả không đổi, chạy lại 0 vụ đổi, reconcile `MISMATCH 0`.
- Lọc phân bổ còn hiệu lực phải dùng `reversedAt: IsNull()` (TypeORM 0.3 bỏ qua `null` trong `where`). Trước 2026-12-04 `GarageVoucherAllocationService` viết `null as never` nên sửa số tiền phiếu không trừ lại nợ và hủy sau khi sửa báo 409. Fake DB `testing/in-memory-ledger.testing.ts` mô phỏng đúng ngữ nghĩa này (`null`/`undefined` bị bỏ qua, `IsNull()` mới lọc).
- QR và danh bạ (KINDU-3057): `recordVoucher`/`updateVoucher` ghép `resolveVoucherQrFields` vào phiếu rồi gọi `CashflowPartnerGarageService.upsertFromVoucher` (SAVEPOINT; sửa phiếu chỉ ghi danh bạ khi chữ ký đối tượng `partnerName|qrAccountNumber|qrBankBin` đổi). Spec dựng service với stub `partners = { upsertFromVoucher: jest.fn() }`.
