---
name: erp-garage-debts
description: Rule nghiệp vụ công nợ, thu chi, hóa đơn và sao kê của phiếu dịch vụ garage (GR-PDV...). Đọc khi kiểm tra "sao còn công nợ", thu dư, chiết khấu, hoa hồng, gắn sao kê, cấn trừ hóa đơn, hoặc sửa dữ liệu thu chi garage.
---

# Công nợ garage

Skill này giữ rule nghiệp vụ. Cách code chạy: `modules/debts-flow-garage`, `modules/debts-garage`, `modules/cases-garage`, `modules/garage-cashflow`.

## 1. Phân loại phiếu dịch vụ trước khi làm

| Loại | Thu chi garage | Gắn hóa đơn | Cấn trừ sao kê |
|---|---|---|---|
| Có xuất hóa đơn | Có. Thu KH, thu BH, hoặc cả hai | Có | Có |
| Không xuất hóa đơn | Chỉ ghi nhận thu chi | Không | Không |

- Xác định "có hóa đơn": `cases_garage.source_snapshot.quoteDetail.hasVatInvoice`, đối chiếu `erp_invoices.settlement_order` VÀ `kgara_case_linked_invoice` (`caseDbId`, `invoiceId`); thiếu một nguồn là sót hóa đơn. Hai nguồn lệch nhau thì hỏi kế toán, không tự chọn.
- Phiếu không xuất hóa đơn: thấy dòng sao kê trùng số tiền cũng không gắn.

## 2. Bên trả

- Xác định theo người chuyển tiền, không theo chữ "bảo hiểm" trong nội dung (khách trả mức khấu trừ thường ghi "thanh toan xe bao hiem").
- Nợ sai do ghi nhầm bên trả: sửa dữ liệu, không đổi cách phân bổ.

## 3. Chiết khấu

- Số phải thu đã là số sau chiết khấu. Không ghi chiết khấu thành phiếu thu.
- Chiết khấu (TK521) giảm doanh thu, không phải chi phí. Không ghi thành phiếu chi.
- Dấu hiệu sai: thu dư (hoặc chi vượt phải trả) đúng bằng `quoteDetail.discountAmount`. Kiểm cả hai phía.

## 4. Hoa hồng

- Phiếu chi hoa hồng không cấn vào công nợ phải thu, không sinh settlement thu.
- `6.1` môi giới, `6.2` giám định viên, `6.3` HH chung, `12` chi ngoài: bắt buộc gắn phiếu dịch vụ.
- `6.1`, `6.2` trừ vào dòng phải trả hoa hồng; không có dòng riêng thì vào dòng NCC. `6.3`, `12` không trừ dòng nào.
- HH chung (`quoteDetail.generalCommissionAmount`), dò 7 phiếu hoàn thành từ 07/2026 (2026-12-08): cả 7 có hóa đơn và tổng hóa đơn = số phải thu, tức HH chung nằm trong số đã xuất, không bị trừ ra.
  - Chỉ `GR-PDV2610-0004` có hóa đơn riêng đúng bằng HH chung. Không được mặc định có hóa đơn riêng như vậy.
  - HH chung đang tạm đứng ngoài phải trả và chưa chia cho KH/BH, chờ kế toán. Không tự quyết.

## 5. Sao kê (chỉ phiếu có hóa đơn)

- Chỉ gắn dòng tiền thật từ KH/BH. Bỏ dòng "Chuyển vốn nội bộ".
- Trùng số tiền chưa đủ: cần thêm số phiếu, biển số hoặc tên người trả. Thiếu thì hỏi.
- Một dòng sao kê dùng chung nhiều hóa đơn: tổng cấn trừ không vượt số tiền của dòng.
- Tổng phiếu garage còn hiệu lực gắn vào một dòng sao kê không vượt số tiền của dòng (thu so với `credit_amount`, chi so với `debit_amount`). Sau mỗi lần dọn hoặc gắn sao kê chạy `check-garage-bank-link-invariants.ts` (chỉ đọc), kỳ vọng `OVERLINK 0` và `ON_CANCELLED_CASE 0`.
- Không tự ghi "đã thu" khi không có bằng chứng. Phiếu tự sinh (Auto Forecast) PAID không có sao kê thì mở lại nợ.

## 6. Sửa dữ liệu

1. Đọc trước, `SELECT current_database();`, báo anh tên DB.
2. Không sửa phiếu LEGACY KGara qua UI hay `updateVoucher` (nợ bị tính trùng).
3. Dùng script: SQL trong một transaction + `GarageAllocationSyncService.syncCase`, dry-run rollback, file revert. Mẫu: `debts-flow-garage/scripts/fix-garage-discount-receipts.ts`.
4. Anh duyệt bảng chạy thử rồi mới `--apply --confirm=<DB>`.
5. Sau khi ghi: chạy lại dry-run và so nợ phải thu trước, sau trên `debts_garage`.

## 7. Phiếu dịch vụ Copy và phiếu đã hủy (2026-12-11, KINDU-4109)

- Phiếu dịch vụ bị hủy rồi tách thành `-CopyN`: khoản thu chỉ nằm ở bản copy. Phiếu thu còn PAID trên phiếu gốc đã hủy là thừa (nó làm dòng sao kê bị gắn vượt và báo cáo thu tiền cao hơn thực tế); hủy phiếu đó, giữ phiếu ở bản copy.
- Hai phiếu dịch vụ giống nhau (cùng khách, biển số, số tiền) cùng đòi một dòng sao kê: so số KGara ghi đã thu và hóa đơn đã cấn trừ trước khi chọn phiếu giữ; nhờ kế toán xác nhận.
- Hủy phiếu thu thừa: thêm vào `helpers/garage-duplicate-receipts.targets.ts` (`keepInOtherCase: true` khi phiếu giữ nằm ở phiếu dịch vụ khác) rồi chạy `cancel-duplicate-garage-receipts.ts` (dry-run, anh duyệt, `--apply --confirm=<DB>`).
- Dự thu tự sinh (EXPECTED) đã có sao kê khớp số tiền, bên trả và hóa đơn: chuyển đã thu bằng bộ `--set` của `link-garage-receipts-to-bank-and-invoices.ts` (chế độ `CONVERT_EXPECTED`; ví dụ `t12e` cho `GR-PDV2611-0008-Copy3` ngày 2026-12-11). Script gắn sao kê trước rồi mới chuyển PAID vì guard KGara chặn phiếu thu đã thu của phiếu dịch vụ có hóa đơn khi chưa có sao kê.
- Trước khi chạy trên DB production, kiểm các migration cashflow V2 đã áp dụng (`migration:show` với `DATABASE_URL` của DB đích); thiếu thì `changeVoucherStatus` lỗi `column v.branch_ids does not exist`.
