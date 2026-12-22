---
name: document-graph-finance
description: Bộ đọc sơ đồ "Chứng từ liên kết" V2 (src/v2/modules/document-graph-finance) dùng chung cho phiếu dịch vụ, hóa đơn và dòng tiền, chỉ đọc bảng V2 - FinanceGraphService.build, FinanceGraphReader, FinanceDocumentReader. Đọc trước khi sửa sơ đồ chứng từ V2 hoặc thêm loại chứng từ vào sơ đồ.
---

# document-graph-finance (src/v2/modules/document-graph-finance)

Plan: `.agents/plans/finance-traceability-v2` (KINDU-5339, 2026-12-19). Module chỉ có service, không controller, không entity.

## 1. Cách gọi

`FinanceGraphService.build('GARAGE_CASE' | 'INVOICE' | 'BANK_TXN', id, userId)` trả `TraceabilityGraphDto` (dùng chung với V1, web dựa vào).

| Module gọi | Route | Kiểm chứng từ gốc |
|---|---|---|
| `cases-garage` | `GET /api/v2/cases-garage/:id/traceability-graph` | `detail.findById` |
| `invoices-finance` | `GET /api/v2/invoices/:id/traceability` | như chi tiết hóa đơn |
| `cashflow-vouchers-management` | `GET /api/v2/cashflow-vouchers-management/:id/traceability-graph` | `detail.findOne` (chi nhánh, xóa mềm) rồi `assertSource` (quyền theo nguồn) |

**Module gọi phải kiểm quyền xem chứng từ gốc trước.** Lõi chỉ chặn khi thiếu user (403), không có nút gốc (404) và che các chứng từ khác theo quyền.

## 2. Thành phần

- `services/finance-graph.reader.ts`: `root(docType, id)` và `expand(node)`; phiếu dịch vụ, phiếu liên quan, thu chi.
- `services/finance-document.reader.ts`: hóa đơn, dòng tiền, bút toán.
- `helpers/garage-graph.sql.ts`, `finance-graph.sql.ts`: câu đọc. `finance-graph.mapper.ts`: nút và cạnh.
- Duyệt, che quyền, tổng hợp ở lõi `core/engines/document-graph`: tối đa 3 chặng, mở theo từng chặng, 4 nút cùng lúc, gộp theo thứ tự nút nên kết quả ổn định.

## 3. Quy tắc

- Giữ id cạnh `e-case-…-inv-…` và nút `manual-<id phiếu thu chi V2>`: web dựa vào.
- Chỉ đọc bảng V2, không gọi `document-traceability.service` (V1). `v2-legacy-tables-boundary.spec.ts` chặn và không còn ngoại lệ import.
- Không import `CasesGarageModule` (vòng). Câu đọc thu chi dùng chung ở `cases-garage/helpers/case-settlement-detail.sql.ts`.
- Không có đơn mua, đơn bán, phiếu kho trên sơ đồ V2. Bút toán lấy từ sổ V2; bút toán chỉ có ở sổ V1 không hiện.

## 4. Kiểm thử

- Jest: `bunx jest src/v2/modules/document-graph-finance src/v2/core/engines/document-graph`.
- Smoke chỉ đọc: `test/smoke/finance-traceability-v2.smoke.mjs` (hóa đơn, dòng tiền; `GRAPH_LATENCY_ID` để đo p95). Smoke có ghi DB cho phiếu dịch vụ: `case-traceability-v2.smoke.mjs`.
