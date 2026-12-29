---
name: debt-invoices-garage
description: Cấn hóa đơn theo từng khoản công nợ của phiếu dịch vụ garage (src/v2/modules/debt-invoices-garage, API /api/v2/debt-invoices-garage) - thu khách, thu bảo hiểm, chi thợ ngoài với hóa đơn theo số tiền, không làm giảm công nợ. Đọc trước khi sửa tình trạng hóa đơn của khoản nợ, đề xuất ghép, chặn gỡ hóa đơn khỏi phiếu, hoặc đọc sổ finance_netoff_allocations.
---

# Cấn hóa đơn theo khoản công nợ garage (KINDU-6605)

## 1. Dữ liệu

- Không có bảng riêng. Dùng sổ `finance_netoff_allocations`: `source_type = 'INVOICE'`, `target_type = 'GARAGE_DEBT'`, `pool = 'GARAGE_DEBT'`. Dòng sao kê cấn hóa đơn là `CASHFLOW → INVOICE`, hai loại không cộng lẫn: mọi SQL đọc sổ phải ghi rõ loại dòng (spec `netoff-ledger-scope.spec.ts`).
- Không ghi `debts_garage`, `debt_allocations_garage`, bút toán, V1. Công nợ chỉ giảm khi có phiếu thu chi.

## 2. API

| Route | Quyền |
|---|---|
| `GET cases/:caseId` | `GARAGE_DEBTS:READ` + `INVOICES:READ` |
| `GET debts/:debtId/candidates?search&page&pageSize` | `GARAGE_DEBTS:UPDATE` + `INVOICES:READ` |
| `POST allocations` `{lines: [{invoiceId, debtId, amount}], dryRun?, note?}` | như trên |
| `POST allocations/reverse` `{allocationIds, note?}` | như trên |

Lệnh ghi kế thừa `AbstractNetoffFlowService`, trả `FlowResult`, bắt buộc `Idempotency-Key`. Khóa theo thứ tự phiếu → hóa đơn → khoản nợ.

## 3. Quy tắc (`rules/debt-invoices.rules.ts`)

- Khoản thu nhận hóa đơn đầu ra, khoản chi nhận hóa đơn đầu vào.
- Không vượt số còn lại của hóa đơn (tổng sau điều chỉnh, không trừ tiền đã thu qua sao kê) và số còn thiếu của khoản. Một hóa đơn chia được cho nhiều khoản, nhiều phiếu.
- Cấn xong hóa đơn tự gắn vào phiếu trong cùng transaction. Còn cấn thì gỡ hóa đơn khỏi phiếu bị 409 (`case-invoice-link.writer.ts`). Gỡ cấn không gỡ liên kết.
- Đề xuất chỉ lấy hóa đơn đã gắn vào phiếu và khớp một-một (lệch tối đa 1 đồng). Trùng số tiền thì không đề xuất.
- Tình trạng: `FULL`, `PARTIAL`, `NONE`, `NOT_ISSUED` (phiếu không xuất hóa đơn), `REVIEW` (hóa đơn hủy hoặc bị thay thế, khoản giảm tiền hoặc hết hiệu lực), `STOCK`, `COMMISSION`.
- Phiếu OJ: khoản nợ chưa hiệu lực tới khi gắn hóa đơn đầu ra vào phiếu.

## 4. Giới hạn đã biết

Dòng `SUPPLIER` có `party_key` (thợ ngoài) chỉ sinh từ bút toán lãi gộp KGara (`payable-split.rule.ts`). Phiếu tạo trên V2 không có bút toán này nên tiền thợ ngoài nằm chung dòng vật tư kho (`STOCK`) và chưa cấn hóa đơn được.

## 5. Web và kiểm thử

- Từ KINDU-6622 web ghi qua `case-settlement-process-garage` (gọi `allocateWithin`, `releaseWithin` của module này) và chỉ còn gọi thẳng `debts/:debtId/candidates`. Danh sách chọn hóa đơn: `erp-web/src/v2/core/cases-garage/components/garage-case-debt-invoices/`.
- Cấn, gỡ hóa đơn ở route riêng cũng đưa phần sao kê cấn hóa đơn của khoản về đúng (cổng `STATEMENT_NETTING`, KINDU-6640).
- Smoke: `test/smoke/garage-debt-invoices.smoke.mjs`. E2E: `bun run e2e:garage-case-settlement` ở erp-web.
- Bảng công nợ garage đọc tổng cấn này thành cột Hóa đơn (KINDU-6679, `cashflow-garage/helpers/debt-invoice-coverage.sql.ts`). Đổi điều kiện hóa đơn hết hiệu lực (`invoiceNetoffBlockedReason`) thì sửa cả SQL đó.
