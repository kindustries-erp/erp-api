---
name: debt-diagnosis-garage
description: Chat tra cứu theo biển số, số phiếu dịch vụ hoặc số tiền vì sao xe garage còn công nợ (src/v2/modules/debt-diagnosis-garage, API /api/v2/debt-diagnosis-garage). Rule kiểm tra hóa đơn, phiếu thu phải gắn sao kê, phiếu không xuất hóa đơn xét theo phiếu thu, dò tiền theo biển số và tên người gửi, xác nhận dòng sao kê. Đọc trước khi sửa rule chẩn đoán hoặc thêm dấu hiệu dò tiền.
---

# Chẩn đoán công nợ garage

## 1. API (quyền `garage_debts:read`)

| Endpoint | Việc |
| :--- | :--- |
| `POST /ask` `{ question, caseId? }` | Chỉ đọc. Nhận biển số, số phiếu dịch vụ, số tiền; có `caseId` thì trả lời đúng phiếu đó. Trả `DIAGNOSIS`, `CHOICES`, `NO_DEBT` hoặc `NOT_FOUND` |
| `POST /confirmations` `{ caseId, managementId, party }` | Ghi nhận dòng tiền đúng là của khách hoặc bảo hiểm |
| `DELETE /confirmations/:id` | Bỏ xác nhận, xóa mềm |
| `POST /receipts` `{ managementId, party, caseSplits, partnerName, paymentContent?, note?, qr*?, dryRun? }` | Lập phiếu thu từ dòng tiền. Quyền `garage_cashflow:create`, bắt buộc `Idempotency-Key`, trả `FlowResult` |

Xác nhận lưu ở `debt_diagnosis_confirmations_garage`, không đổi công nợ, phiếu thu, cấn trừ.

Nhận dạng câu hỏi (2026-12-30, KINDU-6873, `helpers/question-subject.rules.ts`), module không gọi AI:

- Thử lần lượt biển số, số phiếu, số tiền; dừng ở mức đầu tiên có kết quả. Tên khách không được nhận.
- Số phiếu và số tiền chỉ trả lời đúng phiếu khớp, không kéo các phiếu khác cùng xe. Việc tìm phiếu dùng `CaseQuestionMatchService` của `cases-garage`.
- Nhiều phiếu khớp trả `CHOICES`, mỗi lựa chọn có `match { caseId, caseCode, matchedBy, voucherCodes }`.
- Có phiếu nhưng chưa có khoản phải thu trả `NO_DEBT { cases, total }`, không trả `NOT_FOUND`.

### Lập phiếu thu từ dòng tiền (`services/debt-diagnosis-receipt.service.ts`)

- Một transaction: kiểm dòng chưa dùng, khóa khoản nợ, `recordVoucherWithin`, `linkWithin`, rồi kiểm lại sau khi dòng tiền đã khóa.
- Số tiền, ngày, phương thức server lấy theo dòng tiền, không nhận từ client. Người dùng chỉ chọn cách chia, đối tượng, nội dung, ghi chú, thông tin chuyển khoản.
- Một dòng tiền chỉ lập một phiếu thu (409 kèm mã phiếu đang gắn). Kiểm cả liên kết V2 `cashflow_management_id` và V1 `erp_bank_transaction_id`; bỏ V1 thì một khoản tiền bị ghi thu hai lần.
- Mỗi phiếu dịch vụ chia tối đa bằng số còn nợ của đúng bên trả (400). Còn tiền chưa chia thì bắt buộc `note` (400). Dòng chuyển vốn nội bộ bị chặn.
- `ask` trả thêm: `receipts[].unallocated` (tiền phiếu thu chưa chia), `sourceType` và `bankAccountId` của dòng tiền (tài khoản công ty nhận tiền), `receiptCodes` (mọi phiếu còn hiệu lực đang gắn dòng tiền, cùng điều kiện với lệnh `POST /receipts`; khác `usedByCaseCodes` chỉ tính phiếu dịch vụ khác).

## 2. Thứ tự kiểm tra (`helpers/diagnosis.rules.ts`, hàm thuần)

1. Hóa đơn: tổng hóa đơn bán ra còn hiệu lực phải bằng tổng phiếu. Sai hoặc thiếu thì dừng (`NOT_CHECKED`). Bỏ hóa đơn thuế trạng thái 4 (bị thay thế) và 6 (hủy). Gộp `finance_invoices` (`source: V2`) và `erp_invoices` (`source: V1`); web dùng `source` để chọn màn hình mở hóa đơn.
2. Phiếu không xuất hóa đơn (`NOT_REQUIRED`): chỉ xét phiếu thu `PAID`, không dò sao kê. Kết luận `PAID`, `UNDERPAID`, `OVERPAID`, `UNPAID` theo số sổ nợ; phiếu thu mang bằng chứng `NOT_REQUIRED`, không có dòng gợi ý.
3. Phiếu có hóa đơn, phiếu thu `PAID` (`helpers/diagnosis-receipt-evidence.rules.ts`): phải gắn một dòng tiền (V2 `cashflow_management_id`, hoặc V1 `erp_bank_transaction_id`, cùng id) thì là `LINKED`. Chưa gắn mà có dòng cùng số tiền, lệch tối đa 10 ngày, có dấu hiệu khớp thì là `MATCHED`; không có thì `NONE`. Cả `MATCHED` và `NONE` đều là chưa gắn: kết luận `PAID_NO_EVIDENCE` hoặc `UNDERPAID_NO_EVIDENCE`. Phương thức không qua ngân hàng là `NOT_BANK`, không tính là thiếu.
4. Tiền chưa ghi phiếu thu: mọi dòng tiền vào từ 60 ngày trước ngày lập phiếu, kể cả khi số tiền thiếu hoặc dư.

Thu dư: sổ nợ chặn số dư ở 0, nên rule so `paid` với `expected` (`dueOf`) để ra `OVERPAID`; `difference` âm là số dư.

## 3. Dấu hiệu dò tiền (`helpers/diagnosis-bank-match.rules.ts`)

- `STRONG`: đúng biển số, mã phiếu, số hóa đơn. `LIKELY`: đúng tên người gửi. Hai mức này được cộng vào tiền tìm thấy.
- `POSSIBLE`: chỉ trùng số tiền, hoặc đúng tên nhưng ghi biển số khác. Chỉ gợi ý, không cộng, trừ khi người dùng xác nhận.
- Bên trả theo người chuyển tiền. Bỏ dòng chuyển vốn nội bộ và phần tiền phiếu khác đã dùng.
- Tiền nhiều hơn số nợ không có nghĩa là khách trả dư: có thể là tiền mua xe hoặc trả cho phiếu khác cùng xe.

## 4. Đối chiếu dữ liệu thật

Quét chỉ đọc 233 phiếu có phải thu trên `erp_greenway_production_clone_01` ngày 2026-12-25 (298 dòng theo bên trả): không xuất hóa đơn 94 đã thu đủ và 17 chưa thu; có hóa đơn 86 `PAID`, 16 `PAID_NO_EVIDENCE`, 45 `UNPAID`, 4 `UNDERPAID`, 3 `OVERPAID`, 2 `MONEY_FOUND_EXACT`, 2 `MONEY_FOUND_MORE`; hóa đơn sai 16, thiếu 13. Hóa đơn: 166 dòng nguồn V1, 7 dòng V2.

## 5. Chưa làm

- Phiếu thu Chờ duyệt, Đã duyệt (đã trừ nợ theo `voucherSettlesDebt`) và phân bổ thủ công chưa hiện trong chat; chat chỉ liệt kê phiếu thu `PAID`.
- `ledgerDifference` (sổ nợ lệch tổng phiếu, 15 dòng ngày 2026-12-25) chỉ cảnh báo, chưa giải thích nguyên nhân.

## 6. Chấm liên kết khi đối soát theo tháng

`helpers/reconciliation-grade.rules.ts` chấm liên kết hóa đơn và sao kê (Đúng, Cần xem, Sai), dùng lại `bankLineSignals`. Chỉ script chỉ đọc `scripts/reconcile-garage-debts.ts` gọi, API không dùng. `helpers/reconciliation-highlight.rules.ts` so thông tin trùng giữa phiếu, sao kê, hóa đơn để tô màu trên trang, không tham gia chấm. `helpers/reconciliation-document.rules.ts` xác định chứng từ trong kỳ chưa gắn, dùng một phần, dùng hết hay dùng vượt (KINDU-7002). Quy trình: skill `erp-garage-debt-reconciliation`.
