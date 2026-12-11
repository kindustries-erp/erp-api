# Walkthrough: Unified Cashflow V2 API (erp-api)

Plan: `implementation_plan.md` (cùng thư mục). Plane: module `cashflow-vouchers`, Story KINDU-4040..4044.

## Commit (erp-master, local)
| Mốc | Commit | Nội dung |
| :--- | :--- | :--- |
| M1 | `793f6751` | Lõi `cashflow-vouchers-core` đa chi nhánh (`branch_ids`, `partner_id` FK `erp_business_partners`), dời cột garage xuống entity garage, 3 migration |
| M2 | `200fd609` | API đọc `api/v2/cashflow-vouchers-management` |
| M3 | `49407f2d` | API ghi, import, posting, export, masters; mirror V2→V1 và projector V1→V2 trong `legacy/` |
| M4 | `cee32908` | `cashflow-links-flow-core` + `cashflow-links-flow-finance` (link HĐ không cấn trừ), `management-link` trong `debts-flow-garage`, traceability, `@AuditLog` |
| P3 | (commit này) | Module skills, module-map, walkthrough |

## Bằng chứng (erp_demo, 2026-12-10)
- Migration: 2.184/2.184 dòng, tổng debit/credit khớp `erp_bank_transactions` theo BANK/CASH; mã phiếu không trùng; revert rồi chạy lại PASS.
- Smoke `test/smoke/cashflow-vouchers-management.smoke.mjs` A–D: 52/52 PASS; link HĐ không đổi số dòng netoff và bút toán; link/gỡ phiếu garage mirror đúng V2, kgara, settlement.
- Jest các phạm vi chạm: 106 suite / 686 test PASS. `type:check` sạch. Scanner `--strict` chỉ còn 2 WARN procurement có từ trước.

## Việc còn mở
- 3.1.3 Final Gate: push + CI, chờ anh cho phép.
- Dữ liệu: 168 dòng BANK cũ (giờ VN ≥ 17h) hiện lệch +1 ngày ở cả V1 và V2; 3 giao dịch TCB 01/11 00:49–02:04 khác tháng giữa V1 và V2; 4 dòng tiền bị phiếu garage gắn vượt (16.360.380đ).
- erp-web: thêm `CASHFLOW_LINK` vào `TraceabilityRelationType`; gợi ý HĐ dùng GET; UI V2 làm ở plan sau.
- Export Excel chưa kèm link-only.
- Production: chạy 3 migration theo runbook `db-migrate` (backup trước).
