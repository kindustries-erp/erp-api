# Plan A: phiếu thu không sao kê + HH chung (garage, từ 07/2026)

Track: T2 | Branch: `erp-master` | DB: `erp_greenway_production` (xác nhận `SELECT current_database()` trước khi ghi, báo tên DB) | Plane: tạo sau `OK` (project KINDU, module `d49a96a0…`, cycle `a0c83abd…`)
Plan B (cấn trừ HĐ ↔ sao kê trước 07/2026, ảnh hưởng thuế) làm riêng sau.

## Context

Phiếu garage đã xuất HĐ bắt buộc có sao kê, nhưng 45 phiếu thu (07–11/2026) đang ghi tay/tự sinh không sao kê. HH chung là tiền KGara trừ cho khách nhưng V2 vẫn tính phải thu khách đủ HĐ và đang được "bù" bằng phiếu thu tự sinh. Ngoài ra sao kê của Nguyễn Ngọc Huy và Huỳnh Anh Khoa là tiền vay vốn, không được cấn trừ HĐ hay gắn phiếu.

## Quyết định đã chốt

1. HH chung: trừ khỏi phải thu khách, gỡ khỏi công nợ phải trả, không tạo phiếu thu/chi.
2. Phiếu thu tay/tự sinh không sao kê trên phiếu có HĐ: hủy, không tạo dự thu, áp dụng V1 và V2. Nhưng **khớp sao kê trước**: khớp được thì gắn sao kê, không hủy.
3. Sao kê của NGUYEN NGOC HUY và HUYNH ANH KHOA (kể cả ngoài garage): gỡ mọi cấn trừ/gắn phiếu, không dùng làm sao kê để khớp.
4. PnL và dashboard garage chỉ tính từ 07/2026, không đổi sau các thay đổi trên (đã đọc code: lấy doanh thu/chi phí/lợi nhuận từ phiếu, không từ công nợ hay phiếu thu).

## Kết quả quét (chỉ đọc)

- HH chung: 7 phiếu (0067, 0006, 0017, 0026, 0051, 0004, 0056) + 1 phiếu 12/2026 chưa xuất HĐ (155.400).
- 45 phiếu thu không sao kê trên phiếu có HĐ, 378 triệu; 20 phiếu có dòng sao kê chưa gắn cùng số tiền. Lớn nhất: 2611-0041 (63,99 triệu), 2608-0099-Copy1 (59,3 triệu), 2609-0048 BH (57,3 triệu), 2608-0099-Copy1-Copy1 BH (38,6 triệu), 2611-0044 (31,5 triệu).
- Sao kê vay vốn: 97 dòng chuyển đến từ hai người (09/2025–12/2026, ~13,6 tỷ, khớp theo tên trong nội dung/người chuyển). Chỉ **1 dòng có cấn trừ**: 868z2zE-8BH1SVyNq (11/08, 1.000.000, NGUYEN NGOC HUY) cấn trừ HĐ 1444 của GR-PDV2608-0027, kèm settlement và phiếu thu KH 1.000.000. 96 dòng còn lại chưa gắn gì.
- Cách khớp theo tên chưa bắt biến thể tên viết khác (vd "HUYNH A KHOA", số tài khoản người chuyển). Task 1.1.2 mở rộng theo `correspondent_account`.

## Spec

- AC-1: không dòng sao kê nào của hai người còn netoff, settlement hay phiếu thu gắn; 2608-0027 xử lý theo danh sách đã duyệt.
- AC-2: phải thu khách = HĐ khách − HH chung với phiếu có HH chung và HĐ; phải trả không chứa HH chung.
- AC-3: mỗi phiếu thu đã thanh toán trên phiếu có HĐ hoặc có sao kê (không phải của hai người trên), hoặc đã bị hủy theo danh sách đã duyệt.
- AC-4: `reconcile-garage-debts-ledger.ts --target=greenway-production` MISMATCH 0 / UNEXPLAINED 0; revenue/cost/profit từ 07/2026 không đổi (so trước/sau).
- AC-5: chạy lại script không đổi thêm gì (idempotent).

Ngoài phạm vi: Plan B; gắn dòng 1.000.000 của "Ho Thao Suong" (0051), 500.000 thiếu của 0026, chuyển lại 1.510.200 của 0067 vào TK (kế toán).

## Task

- [ ] **1.1.1 Khóa danh sách sao kê vay vốn (chỉ đọc)**: mở rộng nhận diện theo tên, biến thể và `correspondent_account`; xuất danh sách dòng + trạng thái gắn cho anh duyệt.
- [ ] **1.1.2 Khớp sao kê cho 45 phiếu thu (chỉ đọc)**: dò dòng sao kê chưa gắn theo số tiền, biển số, tên khách, số HĐ, loại bỏ dòng vay vốn. Xuất bảng 3 nhóm: khớp chắc (gắn), khớp mờ (hỏi anh), không khớp (đề xuất hủy). Anh duyệt từng nhóm.
- [ ] **2.1.1 Rule sync V2**: phải thu khách trừ HH chung, gỡ HH chung khỏi phải trả (`helpers/case-payable.sql.ts`, `rules/case-commission.rules.ts`, nơi dựng `debts_garage`), spec. Không đổi logic phân bổ.
- [ ] **2.1.2 Chặn phát sinh mới**: không cho tạo phiếu thu tay/tự sinh không sao kê trên phiếu có HĐ; không gắn/cấn trừ sao kê của hai người vay vốn (danh sách cấu hình, không hard-code trong service); bỏ phiếu thu tự sinh cho HH chung; đổi `SUPPORT_PENDING` trong `case-warnings.rules.ts`. Spec đi kèm.
- [ ] **2.2.1 Script dọn dữ liệu** `fix-garage-no-statement-receipts.ts` (mẫu `fix-garage-discount-receipts.ts`, plan helper thuần + spec): (a) gỡ netoff/settlement/phiếu thu của dòng vay vốn, (b) gắn sao kê cho nhóm khớp chắc, (c) hủy phiếu nhóm không khớp, không tạo dự thu, (d) sync lại case và chiếu `cases_garage` qua `LegacyAllocationSyncService.syncCase`. Dry-run mặc định (rollback), `--apply --confirm=erp_greenway_production`, revert JSON trong `backups/garage-debts-cleanup/`. Chạy bằng `node -r ts-node/register/transpile-only -r tsconfig-paths/register`.
- [ ] **3.1.1 Chạy thật** sau khi anh duyệt danh sách (1.1.1, 1.1.2) và kết quả dry-run; lần ghi nào cũng cần anh duyệt riêng. Phiếu 0006, 0004, 0067 (cặp thu/chi tay, chờ chi, chuyển lại TK) không đụng trước khi anh chốt.
- [ ] **4.1.1 QC**: reconcile, so PnL/dashboard trước/sau, kiểm màn V1 và V2 của các phiếu bị đổi, `bunx jest` phần liên quan, `bun run type:check`.
- [ ] **4.1.2 Cập nhật skill** `erp-garage-debts` (HH chung, phiếu không sao kê, sao kê vay vốn) và module skill `debts-flow-garage`; `/sync-agents`; AFFiNE nếu có note, không thì ghi rõ trong báo cáo.
- [ ] **4.1.3 Commit/push `erp-master`** (gồm các thay đổi chưa commit hiện có), chờ CI xanh; Plane Done. Sync nhánh Greenway là bước riêng, hỏi anh.

## Rủi ro và rollback

- Hủy phiếu làm V1 hiện nợ lớn hơn (V1 tính theo phiếu thu). Chỉ hủy nhóm anh đã duyệt.
- Gỡ cấn trừ vay vốn làm HĐ 1444 (GR-PDV2608-0027) quay lại chưa thu 1.000.000 cho đến khi có sao kê đúng.
- Rollback: file revert JSON, hoặc revert commit cho code.

## Session Checkpoint
- Active Task: None. Tiếp theo: 1.1.1 sau `OK`. Lưu bản chốt vào `.agents/plans/garage-no-statement-receipts/implementation_plan.md`.
