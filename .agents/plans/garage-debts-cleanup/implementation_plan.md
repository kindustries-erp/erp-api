# Plan: xử lý phiếu thu trùng + cấn trừ phiếu T10 đã có HĐ và đã thu trên sao kê

Track: T1 | Structure: N/A (script chạy tay) | Repo: `erp/erp-api`, `erp-master` | DB: `erp_greenway_production` (đã xác nhận bằng `SELECT current_database()`) | RequestFeedback: true

## Context

Review trước thấy hai việc: (1) phiếu thu ghi trùng làm `paid_amount` gấp đôi; (2) phiếu dịch vụ còn nợ T10 đã có HĐ và tiền đã về sao kê nhưng chưa gắn phiếu thu, chưa cấn trừ HĐ. Anh đã chốt: phạm vi là mọi phiếu còn nợ T10 có HĐ liên kết (kể cả HĐ ngày T11); gắn dòng sao kê là dòng tiền thật từ khách/bảo hiểm, bỏ dòng "chuyển vốn nội bộ" (TCB 111886 → BIDV 8680073168).

`MIG-20260905-4D5FDC` là phiếu **chi** 12.722.400 (không phải phiếu thu), cùng ngày 05/09, cùng phiếu `GR-PDV2606-0007` với phiếu thu trùng `E6CA83`. Cả hai là bản ghi LEGACY tạo ngày 02/12 khi migrate KGara, không gắn giao dịch ngân hàng nên sao kê không có. Tiền thật là phiếu `MIG-20260603-3F7A0F` (đã gắn sao kê, cấn trừ HĐ 1089).

---

# NHÓM 1. CHẮC CHẮN (làm sau `OK`, vẫn dry-run trước)

Tiêu chí: số tiền khớp chính xác, đúng biển số hoặc số HĐ, chỉ có một cách xử lý.

## 1A. Hủy phiếu thu trùng (7 phiếu thu + 1 phiếu chi)

Phiếu 05/09 không gắn bank, trùng với phiếu cũ đã gắn bank và đã cấn trừ HĐ. Phiếu dịch vụ `exclude_from_debt = true`, không có dòng nợ nên hủy không đảo phân bổ nào.

| Phiếu dịch vụ | Phiếu hủy | Số tiền | Phiếu giữ (có bank) |
|---|---|---|---|
| GR-PDV2606-0007 | `MIG-20260905-E6CA83` (thu) và `MIG-20260905-4D5FDC` (chi) | 12.722.400 | `MIG-20260603-3F7A0F` |
| GR-PDV2606-0009 | `MIG-20260905-1987DF` | 4.417.200 | `MIG-20260612-751AF7` |
| GR-PDV2606-0018 | `MIG-20260905-F7C0A1` | 16.092.000 | `MIG-20260612-E9DE17` |
| GR-PDV2606-0020 | `MIG-20260905-C1007C` | 5.850.000 | `MIG-20260717-D475FA` (6.318.000 = 5.850.000 + VAT 468.000, đã cấn trừ HĐ 1063 đủ 6.318.000) |
| GR-PDV2606-0021 | `MIG-20260905-821BB8` | 6.725.700 | `MIG-20260615-7AD457` |
| GR-PDV2606-0038 | `MIG-20260905-6A0761` | 48.678.110 | `MIG-20260626-55266B` |

Cách hủy: `POST api/v2/cashflow-vouchers-garage/:id/cancel` (qua `GarageDebtsFlowService.changeVoucherStatus`, mirror V1, tính lại `paid_amount`). Không xóa cứng. Riêng `0007` hủy cả cặp thu và chi, không hủy lẻ. Với `0020`: KGara ghi tiền phiếu thiếu VAT (5.850.000 so với HĐ 6.318.000); bút toán cấn trừ và HĐ là đúng, chênh 468.000 là VAT, không phải thu dư.

Bổ sung có bằng chứng rõ: `MIG-20260912-E1D573` (5.063.580) gắn nhầm vào `GR-PDV2605-0013` (tổng 4.914.000, HĐ 928). Giao dịch ngân hàng của nó có nội dung "TT … HD 929" và đã cấn trừ HĐ 929 của `GR-PDV2605-0006` (`MIG-20260912-F10D94`). Hủy `E1D573`; HĐ 928 (4.914.000) chưa có tiền, giữ nguyên.

## 1B. Gắn sao kê và cấn trừ HĐ (7 phiếu dịch vụ T10)

| Phiếu dịch vụ | HĐ | Dòng sao kê (tiền thật) | Xử lý |
|---|---|---|---|
| GR-PDV2610-0023 | 1906 (2.376.000) | TCB 21/10, BH VBI, 2.376.000 | gắn bank vào phiếu có sẵn `PT-GARA-261026-630` (đã `PAID`, thiếu bank), cấn trừ HĐ 1906 |
| GR-PDV2610-0031 | 1923 (5.767.200) | 19/11, TTBT, 5.767.200 | gắn bank vào `PT-GARA-261124-558` (đã `PAID`, thiếu bank), cấn trừ HĐ 1923 |
| GR-PDV2610-0054 | 2099 (5.810.400) | TCB 04/11, "HOANG ANH TT HD 2099" (khớp cả số HĐ và số tiền) | đổi `DT-GARA-261030-071121` (`EXPECTED`) sang `PAID` ngày 04/11, cấn trừ HĐ 2099 |
| GR-PDV2610-0010 | 1963 (5.140.800) | TCB 29/10, MIC, 5.140.800 | thu BH 5.140.800 cho dòng INSURER (tách từ `DT-GARA-261023-011896` 6.220.800), cấn trừ HĐ 1963 |
| GR-PDV2610-0012 | 1929 (12.356.644) | 25/11, Bảo Việt, 12.356.644 | thu BH 12.356.644 cho dòng INSURER (tách từ `DT-GARA-261014-276102`), cấn trừ HĐ 1929 |
| GR-PDV2610-0016 | 1927 (3.901.000) | 20/11, Bảo Việt, 3.901.000 | thu BH 3.901.000 cho dòng INSURER (tách từ `DT-GARA-261014-290128`), cấn trừ HĐ 1927 |
| GR-PDV2610-0044 | 1967 (1.648.700) | 26/11, Bảo Long, 1.648.700 | thu BH 1.648.700 cho dòng INSURER, cấn trừ HĐ 1967 |

Quy tắc chung: nếu có phiếu `PAID` thiếu bank thì chỉ gắn giao dịch; nếu có phiếu `EXPECTED` thì đổi sang `PAID`/tách phần đã thu, không tạo phiếu thứ hai; nếu chưa có thì tạo phiếu thu `PAID` ngày theo sao kê qua `GarageDebtsFlowService.recordVoucher`. Sau đó thêm `erp_invoice_voucher_netoff` (HĐ ↔ giao dịch, không vượt phần còn lại của HĐ và của giao dịch). Giữ nguyên `posting_status`.

---

# NHÓM 2. CẦN ANH CHECK LẠI (chưa làm, chờ anh trả lời từng dòng)

## 2A. Phiếu OJ không xuất hóa đơn (chỉ phân loại, không xử lý tiếp)

Đã dò 14 phiếu OJ: `GR-PDV2608-0016` và `GR-PDV2608-0062` đến `-0074-Copy1`. **Không phiếu nào có HĐ liên kết** (`kgara_case_linked_invoice`). Theo quy tắc skill `garage-cases` mục 5.18, OJ chỉ vào sổ nợ khi đã gắn HĐ đầu ra, nên chưa cấn trừ được. Sẽ xuất danh sách riêng "OJ có HĐ" (hiện 0 phiếu) và "OJ không HĐ" (14 phiếu) để anh theo dõi.

| Nhóm | Phiếu | Ghi chú |
|---|---|---|
| OJ không HĐ | 13 phiếu `0062`–`0074-Copy1`, mỗi phiếu 1 phiếu thu `MIG-20260903-*`, tổng 28.693.224, không gắn bank | giữ nguyên |
| OJ không HĐ | `GR-PDV2608-0016`: 2 phiếu thu `MIG-20260828-7C98BE` (2.885.328) và `PT-GARA-261016-557` (2.862.000), `paid_amount` 5.747.328 so với tổng 2.885.328 | không xử lý tiếp theo yêu cầu; nếu sau này có HĐ thì xét hủy một phiếu |

## 2B. Phiếu T10 chưa kết luận được

| Phiếu dịch vụ | Vấn đề |
|---|---|
| GR-PDV2608-0099-Copy1 (HĐ 1944, 59.322.240) | đã thu 20.000.000 không gắn bank; có 2 giao dịch 38.574.170 (06/11, TTBT) và 79.348.006 (26/11, SAILUN, có thể trả nhiều HĐ), không khớp số tiền còn nợ 39.322.240 (lệch 748.070) |
| GR-PDV2609-0073 (HĐ 2147/2148, 540.000 + 54.216.000) | giao dịch 18.840.600 ngày 28/10 (AAA KINH DO) không khớp, có thể phủ nhiều phiếu (kể cả `GR-PDV2609-0010-Copy1`) |
| Phần HĐ còn lại của nhóm 1 | HĐ 1907 (540.000), 1962 (1.080.000), 1924 (1.620.000), 1930 (1.928.516), 1928 (500.000), 1966 (2.000.000): chưa thấy tiền trên sao kê, giữ nguyên |
| `0004`, `0009`, `0019-Copy1`, `0024`, `0034`, `0036`, `0048`, `0056`, `0009-Copy1` | chưa tìm thấy tiền; nhiều phiếu chưa có HĐ (xe `0034`, `0036`, `0048`, `0019`, `0024`, `0009`) |

---

## Tiền lệ trên Plane

Chưa quét (chế độ plan). Sẽ quét KINDU theo `plane-work-items` mục 5 ngay sau `OK`, trước khi tạo task.

## Task breakdown (chỉ Nhóm 1; Nhóm 2 thêm task khi anh chốt)

Module Plane: `[garage-debts-cleanup]`. Thứ tự DB → API → QC (không có UI).

**Phase 1. DB**
- [ ] **1.1.1 Backup** `pg_dump -Fc` các bảng `cashflow_vouchers_garage`, `debt_allocations_garage`, `debts_garage`, `kgara_cashflow_vouchers`, `kgara_case_settlements`, `kgara_cases`, `erp_invoice_voucher_netoff` vào `backups/` (gitignored). DoD: `pg_restore -l` đọc được. Verification: `pg_restore -l <file> | wc -l`.
- [ ] **1.1.2 Xuất danh sách Nhóm 1 ra CSV** từ truy vấn chỉ đọc để anh duyệt từng dòng. DoD: tổng tiền khớp mục 1A và 1B. Verification: so tổng với plan.

**Phase 2. API (script, không đổi controller)**
- [ ] **2.1.1 Script hủy trùng** `src/v2/modules/debts-flow-garage/scripts/cancel-duplicate-garage-receipts.ts` [NEW]: env tường minh (`load-script-env.ts`), dry-run mặc định, `--apply --confirm=erp_greenway_production`, gọi `changeVoucherStatus`, ghi file revert. DoD: dry-run in đúng 8 phiếu (7 thu, 1 chi). Verification: `bunx jest cancel-duplicate-garage-receipts`.
- [ ] **2.1.2 Spec 2.1.1**: hủy cặp thu/chi, idempotent, từ chối phiếu ngoài danh sách.
- [ ] **2.2.1 Script gắn bank và cấn trừ HĐ** `.../scripts/link-garage-receipts-to-bank-and-invoices.ts` [NEW]: ba nhánh (gắn bank, `EXPECTED` → `PAID`/tách, tạo mới), mirror V1 giữ `bankTransactionId`, thêm `erp_invoice_voucher_netoff`. Kiểm không over-allocation, bank chưa gắn phiếu khác. DoD: dry-run in bảng trước/sau; `--apply` một transaction, rollback nếu lệch.
- [ ] **2.2.2 Spec 2.2.1**: ba nhánh, chặn dùng một giao dịch bank hai lần, chặn cấn trừ vượt HĐ, idempotent.
- [ ] **2.3.1 Cập nhật skill `garage-cashflow` và `debts-flow-garage`** (hai script, quy tắc bỏ dòng chuyển vốn nội bộ); báo AFFiNE nếu có note.

**Phase 3. QC (production, mỗi `--apply` anh duyệt riêng)**
- [ ] **3.1.1** Chạy 2.1.1 `--apply`, rồi `reconcile-garage-debts-ledger.ts` (chỉ đọc): `MISMATCH 0`, `UNEXPLAINED 0`; `paid_amount` các phiếu dịch vụ sau hủy về đúng tổng tiền phiếu (riêng `0020` bằng tổng HĐ có VAT 6.318.000).
- [ ] **3.1.2** Chạy 2.2.1 `--apply`, đối chiếu màn Garage-debts T10: tổng còn nợ 333.625.600 giảm đúng bằng số đã cấn trừ; tab ngân hàng đã gắn các giao dịch.
- [ ] **3.1.3** `bun run type:check`, `bunx jest --forceExit` (phạm vi file đổi), báo scope đã chạy.

## Rollback

Mỗi script ghi file revert (id phiếu, trạng thái cũ, id netoff đã thêm). Hủy là đổi trạng thái nên khôi phục được bằng `changeVoucherStatus`; netoff mới xóa theo id; ngoài ra có bản `pg_dump` ở 1.1.1.

## Phạm vi

In-scope: hai script, spec, cập nhật skill, dữ liệu production theo danh sách đã duyệt. Out-of-scope: đổi `exclude_from_debt`, sửa logic sync KGara gây ghi trùng, đưa phiếu `OJ` vào sổ nợ, hạch toán (`posting_status` giữ nguyên).

Consistency Check: đạt.

## Plane

Module `garage-debts-cleanup`; Story KINDU-3511; Task KINDU-3512 (1.1.1), 3513 (1.1.2), 3514 (2.1.1), 3515 (2.1.2), 3516 (2.2.1), 3517 (2.2.2), 3518 (2.3.1), 3519 (3.1.1), 3520 (3.1.2), 3521 (3.1.3). Cycle: Phase: V2 table row selection + Garage debts (2026-12-07). Tiền lệ: không có item trùng việc.
