---
name: procurement-orders-erp
description: Module tri thức Đơn mua chung V2 trong erp-api (src/v2/modules/procurement-orders-erp, API /api/v2/procurement-orders-erp) dùng để mua tài sản cố định, CCDC, chi phí kèm theo và dịch vụ cho mọi chi nhánh, có duyệt, phát hành, nhận hàng, gắn hóa đơn và sinh thẻ tài sản. Đọc trước khi sửa đơn mua chung hoặc phần nhận tài sản.
---

# Đơn mua chung - Backend (`erp-api`)

Mở lại 2026-12-26 (KINDU-6380). Kế thừa lõi `src/v2/core/data/procurement-orders`. Khác `erp-procurement-orders` (V1) và `garage-procurement-orders` (vật tư Garage), hai module đó giữ nguyên.

## Quy tắc
- Loại dòng: `ASSET` (kèm `assetClass`, `assetCategoryId`), `ASSET_COST` (cộng vào giá gốc tài sản cùng đơn), `SERVICE`. Quy tắc ở `helpers/asset-lines.rules.ts`.
- Bắt buộc chi nhánh và nhà cung cấp trong danh mục. Người lập không tự duyệt. Người được chỉ định duyệt chỉ duyệt hoặc từ chối.
- Nhận hàng `POST :id/acceptances` (hủy: `acceptances/:acceptanceId/void`): chọn `PENDING` (có hoặc chờ hóa đơn) hoặc `NONE`; các lần sau theo lựa chọn đầu. Cùng transaction sinh thẻ nháp (`createDraftAssets`).
- Hủy lần nhận chỉ khi thẻ còn nháp và chưa có phiếu (`releaseDraftAssets`).
- Gắn hóa đơn mua sau khi phát hành: `helpers/order-invoice-link.helper.ts`; hóa đơn trong bút toán: `posting-flow-finance/helpers/asset-order-invoice.ts`.
- DTO riêng của module tên `ProcurementOrderErp*` (không dùng tiền tố `Erp`, xem `v2-naming.spec.ts`).
- Quyền `procurement_orders`, theo chi nhánh bằng `@BranchScoped`.

Chưa làm: nhập kho hàng thường, đề nghị mua cho đơn chung.
