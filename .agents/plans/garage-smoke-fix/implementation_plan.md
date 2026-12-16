# Sửa 4 smoke garage lỗi sẵn và bước A2 (erp-api)

Track: QC · Structure: N/A (chỉ `test/smoke/`) · DB thử: `erp_demo` · Plane: Story KINDU-4947 (module `v2-standalone-garage`, cycle 29/12–02/01), task KINDU-4948..4958.
Consistency Check: đạt. Anh `OK` 2026-12-16: theo đề xuất (smoke kiểm nhất quán V2, lệch V1 in INFO kèm nguyên nhân); QR chuyển sang V2; V2 trống cũng được, data V1 sẽ migrate sau khi V2 chuẩn.

## Nguyên nhân
| Smoke | Bước | Nguyên nhân |
| :-- | :-- | :-- |
| `garage-cashflow-v2` | A2 | route `/vouchers/dashboard` đã đổi thành `/api/v2/cashflow-garage/overview` (`{metrics, sections}`) ở KINDU-4676 |
| `garage-cashflow-qr` | 8/10 | gọi API V1, thiếu phương thức và nội dung thanh toán; tạo hỏng nên các bước sau gọi `/null` |
| `cases-garage-v2` | 1–2 | tạo phiếu dịch vụ bắt buộc `customerPhone` từ 2026-12-05 |
| `garage-debts-v2` | 8 | so V1 với V2 (phải trả, analytics, thứ tự, số dòng dịch vụ) |
| `garage-dashboard-v1-v2` | 3 | KPI tháng: số lệnh, tiền; nghi phiếu NATIVE |

## Spec
- AC-1: A2 gọi overview, kiểm 7 chỉ số.
- AC-2: smoke QR trên API V2 (tạo, sửa, null xóa, đọc lại), dọn bằng hủy phiếu.
- AC-3: `cases-garage-v2` chạy hết, dọn vụ việc và khách thử.
- AC-4: mỗi chỗ V2 lệch V1 có giải thích theo dữ liệu nguồn; smoke kiểm nhất quán V2, lệch V1 in INFO. Smoke pass khi V2 trống (bước cần dữ liệu thì SKIP có ghi chú).
- AC-5: 9 smoke garage pass trên `erp_demo`, không còn dữ liệu thử.
- Ngoài phạm vi: sửa code V1, sửa logic V2 (thấy lỗi V2 thì dừng báo anh, tách task).

## Task
- [x] 1.1.1 (KINDU-4948) Giải thích lệch phải trả, nợ quá 90 ngày theo vụ việc. → AC-4
- [x] 1.1.2 (KINDU-4949) Giải thích lệch analytics, thứ tự trang vụ việc, số dòng dịch vụ. → AC-4
- [x] 1.1.3 (KINDU-4950) Giải thích lệch KPI tháng. → AC-4
- [x] 2.1.1 (KINDU-4951) `garage-cashflow-v2.smoke.mjs` A2 → overview. → AC-1
- [x] 2.2.1 (KINDU-4952) `garage-cashflow-qr.smoke.mjs` → API V2. → AC-2
- [x] 2.3.1 (KINDU-4953) `cases-garage-v2.smoke.mjs` gửi SĐT, dọn khách. → AC-3
- [x] 2.4.1 (KINDU-4954) `garage-debts-v2.smoke.mjs` bất biến V2, lệch V1 INFO. → AC-4
- [x] 2.5.1 (KINDU-4958) `garage-dashboard-v1-v2.smoke.mjs` tách NATIVE, lệch V1 INFO. → AC-4
- [x] 3.1.1 (KINDU-4955) Chạy 9 smoke garage, kiểm không sót dữ liệu. → AC-5
- [x] 3.2.1 (KINDU-4956) Skill `erp-e2e-api-smoke`, `cashflow-vouchers-garage`.
- [ ] 3.2.2 (KINDU-4957) Commit, pull --rebase, push, CI xanh.

## Kết quả Phase 1 (2026-12-16, `erp_demo`, chỉ đọc)
- Phải trả: V2 thấp hơn V1 49.938.575 về chi phí = đúng tổng chiết khấu TK521 của 57 phiếu (V2 trừ chiết khấu khỏi chi phí và doanh thu, `resolveSyncedResult`). Số dư lệch 29.273.650 trên 26 xe, cùng nguyên nhân; phiếu có chiết khấu bằng toàn bộ chi phí thì V2 không còn dòng phải trả (VOID). Nợ quá 90 ngày, analytics phía phải trả cùng nguyên nhân; phía phải thu khớp.
- Đã trả lệch 17.143.665 ở 2 xe: 70LD00642 V1 cộng tiền trả dư vào "đã trả", V2 giới hạn bằng phải trả (12.067.665); 51L24803 5.076.000 (xem Phát hiện).
- Vụ việc: V2 nhiều hơn 4 phiếu NATIVE (742 so với 738), phiếu NATIVE mới nhất đứng đầu nên thứ tự trang 1 lệch. Dòng dịch vụ: V2 nhiều hơn đúng 46 dòng của 4 phiếu NATIVE (bỏ NATIVE thì 5.190 = 5.190).
- KPI tháng 12: phiếu KGara GR-PDV2611-0029 kết thúc trên KGara 20/11, ngày hoàn thành bị sửa đè ở V2 thành 13/12 (overrides.completedAt), nên V2 tính tháng 12.
- **Phát hiện chưa xử lý:**
  1. GR-PDV2609-0025 (51L24803): phiếu chi PC-GARA-261019-786 5.076.000 nội dung "3. BH thanh toán" (nội dung của phiếu thu) gắn phiếu có chi phí 0 sau chiết khấu; dòng phải trả VOID nhưng vẫn giữ `settled_amount` 5.076.000 nên khoản chi này không hiện ở đâu trên V2. Phiếu anh em GR-PDV2610-0017 có phiếu chi PC-GARA-261019-442 cùng số tiền, cùng nội dung. Nghi dữ liệu nhập sai/trùng, và sổ nợ V2 không đảo phân bổ khi VOID dòng phải trả.
  2. Overview công nợ V2 thiếu thu dư (`overCollected`, 19 phiếu, 113.801.046) và chi dư (`overPaid`, 5 phiếu, 5.643.360) so với V1.

## Kết quả Phase 2–3 (2026-12-16, `erp_demo`, API riêng cổng 10093)
- `garage-cashflow-v2` 28/28; `garage-cashflow-rules` 23/23; `operating-expenses-garage` 22/22; `garage-v2-standalone` 4/4; `garage-debts-v2` 48/48 (lệch V1 in INFO); `garage-cashflow-qr` 12/12 (API V2); `cases-garage-v2` 33/33; `garage-dashboard-v1-v2` lỗi 0 (3 mục lệch V1 tháng 12 in INFO, 19 kiểm nhất quán V2 đạt). `garage-v2-branch-scope` chưa chạy: cần `E2E_ERP_BRANCH_IDS` (2 chi nhánh).
- Gỡ khóa `cases-garage-v2` lộ thêm 2 chỗ smoke cũ: phiếu mới mặc định `QUOTED` (đổi bước trạng thái và công đoạn sang `CUSTOMER_APPROVED`), mã nhân viên do hệ thống sinh (bỏ `employeeCode`). Phiếu tiến độ nay luôn được xóa mềm.
- Dọn: lần chạy đầu sót phiếu `PRG-98555` (VV-20261216-003), đã xóa mềm qua API. DB không còn phiếu, khách, nhân viên, phiếu thu chi thử.
- Việc tách riêng: KINDU-4959 (khoản chi trên dòng phải trả VOID), KINDU-4960 (thu dư, chi dư ở tổng quan V2).

## ⏸️ Session Checkpoint
- Active Task: 3.2.2
- Hành động tiếp theo khi Resume: commit, push erp-api, chờ CI.
