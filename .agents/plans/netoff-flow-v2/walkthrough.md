# Netoff Flow V2: walkthrough

## 1.1.1 Gate 0 (2026-12-13, DB `erp_demo`, chỉ đọc)
- `erp_invoice_voucher_netoff`: 1970 dòng; cặp trùng 0; số tiền không dương 0.
- Cột: id, invoice_id, bank_transaction_id, net_off_amount (NOT NULL), created_at/updated_at (timestamp không tz). FK cascade tới hóa đơn và giao dịch.
- Dòng tiền bị cấn vượt: 0. Hóa đơn bị cấn vượt: 2 (V2 không tự sửa, chỉ chặn cấn thêm).
- Dòng netoff không có `cashflow_vouchers_management` còn sống: 0.

## 1.1.2 Migration `20261213100000-create-finance-netoff-allocations`
- Backup trước: `backups/erp_demo-pre-netoff-20261213114605.dump`.
- Áp trên `erp_demo`; down rồi up lại sạch; entity không lệch schema. Spec 3/3.

## Phase 2: lõi và API (2026-12-13)
- Lõi `v2/core/netoff-flow-core` (contracts, engine kiểm thuần, abstract service) và module `v2/modules/netoff-flow-finance` (adapter nguồn/hóa đơn/sổ, cầu V1, query, after-commit, facade, controller).
- Scorer gợi ý chuyển sang `cashflow-links-flow-core/engines`; `ErpInvoicesCoreModule` export thêm `InvoiceBranchService`.
- Smoke `test/smoke/netoff-flow-finance.smoke.mjs` trên `erp_demo`: ALL PASS (16 mục), dữ liệu thử đã đảo, V1 vẫn 1970 dòng; sổ V2 giữ lịch sử dòng đảo.
- Script `scripts/reconcile-netoff-ledger.ts`: dry-run toàn bộ 1970 cặp `V1_ONLY`, `AMOUNT_DIFF` 0; `--apply` thử tháng 2025-09 (12 cặp), sau đó lệch 0.
- Hóa đơn cấn vượt (đã trừ bù điều chỉnh): C25TGA-142, C25TGA-2 (bù điều chỉnh), C25TVN-148 (dư 3.000.000), C26TGA-1344 (dư 1đ). Không tự sửa.

## Phase 3: web cấn trừ
- `v2/core/netoff` và mục "Cấn trừ hóa đơn" trong drawer dòng tiền.

## Phase 4: file đối chiếu
- Migration `20261213110000-create-finance-reconciliation-batches` (backup `backups/erp_demo-pre-recon-20261213120452.dump`), down/up sạch.
- API `reconciliation/*`, web `v2/core/reconciliation`, nút "Đối chiếu".
- Smoke `netoff-reconciliation.smoke.mjs`: 18/18 PASS.

## Phase 5: QC (2026-12-13, `erp_demo`)
- E2E `e2e:cashflow-netoff-v2`: 12/12 PASS (chạy trên API và web tạm ở 127.0.0.1).
- E2E bắt lỗi hộp xác nhận bị lớp phủ đè (không bấm được "Xác nhận"); đã sửa.
- Dữ liệu còn lại trên demo: 12 dòng sổ LEGACY (chạy thử `reconcile --apply` tháng 2025-09), các dòng sổ đã đảo và 16+ lô đối chiếu thử; V1 vẫn 1970 dòng.
- Chưa làm: mở file bằng Excel thật để xem dropdown (mới kiểm bằng ExcelJS); không chạy gì trên production.
