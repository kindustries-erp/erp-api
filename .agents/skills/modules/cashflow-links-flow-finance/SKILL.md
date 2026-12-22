---
name: cashflow-links-flow-finance
description: Orchestrator link dòng tiền V2 ↔ hóa đơn (api/v2/cashflow-links-flow-finance) trên lõi cashflow-links-flow-core - link-only qua cashflow_invoice_links, không cấn trừ, không bút toán, chặn HĐ trạng thái 4/6, gợi ý HĐ có chấm điểm. Đọc trước khi sửa link dòng tiền ↔ HĐ hoặc dựng biến thể link mới.
---

# cashflow-links-flow-finance (src/v2/modules/cashflow-links-flow-finance)

Lõi: `src/v2/core/flows/cashflow-links` (orchestrator sinh bằng plop). Plan: `.agents/plans/cashflow-vouchers-management-v2` (M4, KINDU-4043).

## 1. Lõi `cashflow-links-flow-core`
- `AbstractCashflowLinksFlowService` kế thừa `AbstractFlow` (`core/flows/base`): `linkPairs` (`cashflow-links.link`), `unlinkPair` (`cashflow-links.unlink`), mỗi lệnh một transaction. Khóa dòng tiền rồi đích theo id tăng dần; gộp cặp trùng; cặp đã link bỏ qua (idempotent, trả trong `skipped`); hook `checkPair` trả lý do để chặn; đích bị chặn gom hết vào `issues` (`BLOCKED_TARGET`, `PAIR_REJECTED`); sự kiện `CASHFLOW_LINKED`/`CASHFLOW_UNLINKED` phát sau commit. Tối đa `MAX_CASHFLOW_LINK_PAIRS = 200` cặp mỗi lệnh.
- Port: `CashflowLinkVoucherPort.lockVouchers`, `CashflowLinkTargetPort{documentType, lockTargets}`, `CashflowLinkStorePort{findActive, insert, remove}`, `CashflowLinksFlowEventPort`.

## 2. Route (`api/v2/cashflow-links-flow-finance`)
- `GET vouchers/:voucherId/invoice-suggestions?limit=` (1..50, quyền đọc).
- `search=` (tối đa 100 ký tự) ở route gợi ý: tìm theo số HĐ, ký hiệu, đối tác, MST, diễn giải, số tiền (điều kiện chung `invoice-search.sql.ts` của `v2/core/data/invoices`); cả HĐ ra và vào, đúng chiều xếp trước, bỏ HĐ đã link/đã cấn và trạng thái 4/6, tối đa 20. Kết quả có thêm `partnerName`, `invoiceDirection`.
- `POST vouchers/:voucherId/invoice-links` `{invoiceIds, note?, linkSource?}`; `DELETE vouchers/:voucherId/invoice-links/:invoiceId`; `POST invoices/:invoiceId/voucher-links` `{voucherIds, note?, linkSource?}`.
- Quyền: facade kiểm dòng tiền trong phạm vi chi nhánh (404), quyền theo nguồn BANK/CASH (`CashflowSourceAccessService`) và `INVOICES:READ` (403). `linkSource` ∈ MANUAL|SUGGESTION|SCRIPT, mặc định MANUAL. `@AuditLog` INVOICE_LINK / INVOICE_UNLINK.
- `GET invoices/:invoiceId/voucher-links` (kèm `canUnlink`) và `GET invoices/:invoiceId/voucher-suggestions?search&limit` (chỉ nguồn được sửa): mục liên kết trong drawer hóa đơn V2, đọc qua `services/invoice-voucher-link-query.service.ts`.
- Lệnh ghi (POST, DELETE) bắt buộc header `Idempotency-Key`, nhận thêm `dryRun`, trả `FlowResult`. `data` của link: `{linked, skipped}`, của gỡ: `{unlinked}`; mỗi cặp là `{source: {type: 'CASHFLOW', id, code}, target: {type: 'INVOICE', id, code}}`; `balances` luôn rỗng. Lỗi 400 `{message, issues}`.
- Gỡ là xóa mềm (`extra_data.removedBy/removedAt/removeNote`); body của DELETE (`{dryRun?, note?}`) không bắt buộc.

## 3. Quy tắc
- Chỉ ghi `cashflow_invoice_links`. Không ghi sổ cấn trừ, không trừ công nợ HĐ, không sinh bút toán (integration spec `cashflow-links-flow-finance.integration.spec.ts` chứng minh).
- Chiều: HĐ đầu ra ↔ dòng thu, HĐ đầu vào ↔ dòng chi. Chặn HĐ trạng thái thuế 4 (bị thay thế) và 6 (hủy) qua `NETOFF_BLOCKED_TAX_STATUSES` (`@/erp-invoices-core/helpers/invoice-tax-status.helper`).
- Đối tác HĐ suy từ MST nối `business_partners_management.tax_code` (bên mua cho HĐ ra, bên bán cho HĐ vào).
- Gợi ý (`helpers/cashflow-invoice-link-scorer.helper.ts`): ứng viên trong cửa sổ -60/+30 ngày, cùng đối tác hoặc lệch tiền ≤ 5% hoặc số HĐ nằm trong diễn giải; loại HĐ đã link hoặc đã cấn trừ với dòng này. Điểm: tiền khớp 50 / gần (≤ max(1.000đ, 1%)) 30 / ≤ 5% 15; đối tác 30; số HĐ trong diễn giải 40; ngày ≤ 3 ngày 15, ≤ 15 ngày 8. Mức HIGH ≥ 80, MEDIUM ≥ 50.
- Truy vết chứng từ: cạnh `CASHFLOW_LINK` "Hóa đơn liên kết (không cấn trừ)" (`src/common/services/document-traceability-cashflow-link.reader.ts`), bỏ khi đã có cạnh NET_OFF cùng cặp. erp-web phải thêm `CASHFLOW_LINK` vào union `TraceabilityRelationType`.

## 4. Kiểm thử
- `bunx jest src/v2/core/flows/cashflow-links src/v2/modules/cashflow-links-flow-finance`.
- Smoke phần C của `test/smoke/cashflow-vouchers-management.smoke.mjs` (link → link lại bỏ qua → gỡ; netoff và bút toán không đổi).
