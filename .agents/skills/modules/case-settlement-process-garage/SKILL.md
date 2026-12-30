---
name: case-settlement-process-garage
description: Orchestrator thu tiền, chi tiền, gắn sao kê và cấn hóa đơn theo từng khoản của phiếu dịch vụ garage trong một transaction (src/v2/modules/case-settlement-process-garage, API /api/v2/case-settlement-process-garage). Đọc trước khi sửa phần "Thanh toán theo khoản" ở tab Tài chính, lệnh settle, release, gợi ý sao kê cho khoản nợ, thứ tự khóa phiếu và khoản nợ, hoặc thêm đường ghi liên kết tiền, sao kê, hóa đơn.
---

# Thanh toán theo khoản của phiếu dịch vụ (KINDU-6622, KINDU-6640)

Một lệnh cho một khoản nợ: đủ hết hoặc không ghi gì. Module `-process-` có controller riêng, không module nào import; nó chỉ điều phối, quy tắc nằm ở flow đang có. Không có bảng riêng, không migration.

## 1. API

| Route | Việc |
|---|---|
| `GET cases/:caseId` | Từng khoản: phiếu thu chi, sao kê, hóa đơn, `todo`, `action`, quyền từng bước. Mỗi phiếu có `invoices[]` (hóa đơn đang cấn với sao kê của phiếu, `inCase: false` là hóa đơn chưa gắn vào phiếu dịch vụ). `otherVouchers`: phiếu không trừ khoản nào và phần Khác. `reference`: số phải thu trên phiếu dịch vụ, chỉ có khi không có khoản phải thu (KINDU-6815) |
| `GET debts/:debtId/statement-candidates?voucherId&search&page&pageSize` | Sao kê chọn được. Có `voucherId` thì so với tiền của phiếu, không thì so với số còn nợ |
| `POST settle` `{debtId, payment?, invoices?, netting?, dryRun?}` | `netting: true`: chỉ cấn sao kê với hóa đơn đã có. `payment.kind`: `STATEMENT` (lập phiếu từ dòng sao kê), `CASH`, `VOUCHER` (gắn sao kê vào phiếu đã có) |
| `POST release` `{debtId, voucherId?, cancelVoucher?, allocationIds?, dryRun?}` | Gỡ sao kê, gỡ hóa đơn, hoặc hủy phiếu |

Lệnh ghi kế thừa `AbstractFlow`, bắt buộc `Idempotency-Key`, trả `FlowResult`. `dryRun` chạy đủ rồi rollback, trả `issues`; web dùng làm phần "Khi bấm Lưu".

## 2. Lệnh gọi những gì

- Phiếu thu chi, trừ nợ: `GarageDebtsFlowService`. Gắn sao kê: `GarageVoucherManagementLinkService`. Hóa đơn với khoản: `DebtInvoicesCommandService`. Sao kê với hóa đơn: `NetoffFlowCommandService`.
- Sau commit chia sự kiện về nơi nhận đang có (`CaseSettlementEventsService`) để bút toán vẫn dựng lại.

## 3. Quy tắc

- Chỉ phiếu thu chi làm giảm nợ. Gắn sao kê, cấn hóa đơn không trừ thêm.
- Không vượt số còn nợ, số còn lại của sao kê, số còn lại của hóa đơn. Thu dư vẫn làm ở drawer phiếu thu chi.
- Sao kê tự cấn với hóa đơn của chính khoản đó, hóa đơn cũ trước, tối đa bằng tiền của phiếu.
- Chặn dòng chuyển vốn nội bộ và dòng đã có phiếu thu chi V1. Kiểm phiếu V1 bằng `helpers/legacy-statement-voucher.sql.ts`: chỉ đọc cột V1, ngoại lệ khai rõ trong `v2-legacy-tables-boundary.spec.ts` và `legacy-boundary.spec.ts`; bỏ được khi V1 tắt hẳn.
- Gỡ sao kê thì gỡ luôn phần cấn sao kê với hóa đơn của khoản, phiếu giữ nguyên. Dòng cấn dùng chung cho khoản khác thì đảo rồi ghi lại phần của khoản kia. Hủy phiếu là lựa chọn riêng, nợ tăng lại.
- Tiền mặt không đòi sao kê. Phiếu không xuất hóa đơn không đòi hóa đơn, trừ khi đã gắn sẵn hóa đơn vào phiếu.

### Phần cấn sao kê với hóa đơn đi theo mọi lệnh thu chi (KINDU-6640)

- Một quy tắc cho cả tab Tài chính và trang Thu chi: `StatementNettingService` chụp tình trạng trước, chạy thân lệnh, so với sau, ghi phần chênh qua sổ cấn trừ trong cùng transaction. Quy tắc tính ở `planResync` (`rules/statement-invoice.rules.ts`). Chỉ đụng hóa đơn đã cấn vào khoản mà phiếu trả; phần của khoản khác và phần cấn tay giữ nguyên.
- `cashflow-garage` không import module này: gọi qua cổng `STATEMENT_NETTING` (`ports/statement-netting.port.ts`, `StatementNettingGate`, tìm lười bằng `ModuleRef`). Chỉ lệnh ngoài cùng bọc `gate.around(...)`; hàm `...Within` không tự cấn. Đang bọc: tạo, sửa, đổi trạng thái, hủy phiếu; gắn, gỡ sao kê; phân bổ nợ tay; file đối chiếu; phiếu từ chẩn đoán công nợ; route hóa đơn riêng. Thêm lệnh mới mà quên bọc thì `garage-link-write-boundary.spec.ts` đỏ.
- Báo qua `issues` mức `warning`, có cả khi `dryRun`: `NETTING_RELEASED`, `NETTING_ADDED`, `NETTING_SKIPPED`.
- Quyền: gỡ thì phần cấn đi theo, không đòi thêm quyền. Cấn thêm cần quyền sửa nguồn sao kê; thiếu thì phiếu vẫn lưu, khoản có `todo: NETTING` để người có quyền bấm Bổ sung.
- Chưa xử lý: mở lại phiếu dịch vụ đã hoàn thành làm khoản nợ biến mất thì phần cấn vẫn có thể treo.

## 4. Thứ tự khóa (bắt buộc)

Dãy số phiếu → phiếu thu chi có sẵn → phiếu dịch vụ → khoản nợ → dòng tiền → hóa đơn. Dùng `lockVouchersAndCases` (`cashflow-garage/helpers/voucher-lock.helper.ts`), không tự khóa ngược. Riêng cấn hóa đơn khóa hóa đơn trước khoản nợ; an toàn vì đã giữ khóa phiếu dịch vụ.

## 5. Không ghi tắt

`garage-link-write-boundary.spec.ts` chỉ cho các file đã liệt kê ghi `debt_allocations_garage`, `case_invoice_links_garage` và cột `cashflow_management_id`; sổ `finance_netoff_allocations` do `netoff-ledger-scope.spec.ts` giữ. Cần ghi thì gọi flow, không thêm file vào danh sách.

## 6. Web và kiểm thử

- Hiển thị: `erp-web/src/v2/core/cases-garage/components/garage-case-settlement/`. Ghép: `modules/cases-garage/components/garage-case-settlement-panel/`, `api/caseSettlementApi.ts`.
- Smoke: `bun run test:smoke:garage-case-settlement` (cần `CASE_SETTLEMENT_SMOKE_WRITE=1`). E2E ở erp-web: `bun run e2e:garage-case-settlement`, `bun run e2e:garage-cashflow-one-rule` (dữ liệu thử chung: `e2e/garage-settlement-fixture.mjs`).

## 7. Giới hạn đã biết

Phiếu tạo trên V2 chưa tách tiền thợ ngoài khỏi vật tư kho nên chưa có nút Chi tiền cho phần đó (xem `debt-invoices-garage` mục 4).
