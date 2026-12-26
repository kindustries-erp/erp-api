---
name: fixed-assets-finance
description: Module tri thức Tài sản cố định và công cụ dụng cụ V2 trong erp-api (src/v2/modules/fixed-assets-finance, API /api/v2/fixed-assets-finance) gồm nhóm tài sản, thẻ sinh từ đơn mua chung, số đầu kỳ, chốt và bỏ chốt khấu hao phân bổ theo chi nhánh từ 01/2027, phiếu biến động, kiểm kê, báo cáo và bút toán. Đọc trước khi sửa thẻ tài sản, khấu hao, phân bổ CCDC hoặc khoản khấu hao trong lãi lỗ Garage.
---

# Tài sản cố định và CCDC - Backend (`erp-api`)

Chốt 2026-12-26, KINDU-6380 đến 6383. Áp dụng từ kỳ 01/2027.

## 1. Bảng (DB, đuôi `_finance`)
`fixed_asset_categories`, `fixed_assets`, `fixed_asset_allocations`, `fixed_asset_events`, `fixed_asset_runs`, `fixed_asset_run_lines`, `fixed_asset_movements`, `fixed_asset_counts`, `fixed_asset_count_lines`. Migration `20261226100000` đến `20261226150000`.

## 2. API `/api/v2/fixed-assets-finance`
`categories`, `assets` (sửa, `put-in-use`, `back-to-draft`, `movements`), `opening` (nhập tay, Excel), `runs` (xem trước, chốt, `reopen`), `report`, `movements` (`cancel`), `counts`. Quyền `fixed_assets`, theo chi nhánh bằng `@BranchScoped`.

## 3. Quy tắc
- Thẻ mua chỉ sinh từ lần nhận của đơn mua chung (`helpers/asset-intake.ts`, chạy trong transaction nhận hàng). Mua N cái ra N thẻ, phần lẻ vào cái cuối. Không có API tạo thẻ mua tay.
- Khấu hao đường thẳng. Tháng đưa vào dùng tính tròn, trước 01/2027 thì tính từ 01/2027, tháng cuối nhận phần lẻ. CCDC tối đa 36 tháng.
- Chốt theo từng chi nhánh, tuần tự từng tháng. Khóa bằng `lockBranches` (advisory lock) nên hai người bấm cùng lúc thì một người nhận 409. Nhận ngày và kỳ tối đa tới hết tháng sau.
- Bỏ chốt: chỉ tháng mới nhất, bút toán chưa duyệt, chưa có phiếu biến động sau đó.
- Phiếu `TRANSFER`, `ADJUST`, `DISPOSAL`, `LOSS` có hiệu lực ngay, giữ `before` để hủy; chỉ hủy phiếu mới nhất. Đổi người giữ trong cùng chi nhánh không xét kỳ, không sinh bút toán.
- Đầu kỳ không sinh bút toán; báo cáo chỉ cảnh báo lệch với sổ cái.

## 4. Hạch toán (`posting-flow-finance/adapters/stock/asset-*.adapter.ts`)
| Sự kiện | Bút toán |
|---|---|
| Nhận, có hoặc chờ hóa đơn | Nợ 211/242, Có 335, sổ 1 |
| Nhận, không hóa đơn | Nợ 211/242, Có 331, sổ 0 |
| Hóa đơn về | Nợ 335 + 1331, Có 331 |
| Khấu hao, phân bổ | Nợ chi phí, Có 214/242; chi nhánh khác chịu thì cân qua 1388 |
| Thanh lý, mất | Nợ 214 + 811, Có 211/242 |

Mỗi sổ một bút toán, trạng thái chờ duyệt.

## 5. Liên quan
- Lãi lỗ Garage từ 01/2027 lấy khấu hao đã chốt; khoản `KHAU_HAO` nhập tay từ 01/2027 bị chặn và không được cộng (`operating-expenses-garage/helpers/garage-depreciation.ts`, `cases-garage/services/period-opex-summary.service.ts`).
- Đơn mua: skill `procurement-orders-erp`.

## 6. Test
Spec cạnh service và engine; dùng `testing/fake-manager.ts` làm kho giả. E2E: `bun run e2e:fixed-assets` ở erp-web.

Chưa làm: khấu hao kiểu khác đường thẳng, dữ liệu V1. Ngưỡng 30 triệu chờ kế toán xác nhận.
