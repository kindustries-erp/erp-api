---
name: approvals-inbox
description: Module backend hộp "Chờ tôi duyệt" (v2, chỉ đọc) tại /api/v2/approvals-inbox - gom chứng từ đang chờ người đăng nhập duyệt từ đề nghị mua Garage, đơn mua Garage, bút toán chờ duyệt và phiếu thu chi Garage. Không có bảng riêng; lọc theo quyền duyệt của từng loại. Dùng khi thêm loại chứng từ vào hộp duyệt hoặc sửa luật lọc.
---

# Module Backend Tri Thức: Approvals Inbox (`approvals-inbox`)

## 1. Tổng quan

- **Endpoint** (prefix `/api/v2/approvals-inbox`, chỉ `JwtAuthGuard`, không `RequirePermissions`):
  - `GET /` danh sách gộp, tham số `page`, `pageSize` (mặc định 20, tối đa 100), `docType?`.
  - `GET /count` trả `{ total, byType, types }`.
- **Chỉ đọc, không có bảng, không migration.** Duyệt và từ chối vẫn gọi endpoint của module gốc.
- **Lõi** `src/v2/core/engines/approval/`: hợp đồng `ApprovalInboxSource`, `ApprovalInboxItem`, `ApprovalInboxContext` (`contracts/approval-inbox.contract.ts`) và luật lọc `isAwaitingDecisionBy`, `approvalInboxScopeSql` (`approval-inbox-filter.helper.ts`).
- **Module** `src/v2/modules/approvals-inbox/`:
  - `config/approvals-inbox.config.ts`: enum `ApprovalInboxDocType`, `APPROVAL_INBOX_SOURCE_LIMIT` (200) và khai báo từng nguồn.
  - `sources/sql-approval-inbox.source.ts`: `SqlApprovalInboxSource` dựng truy vấn từ khai báo (mọi tên bảng, cột là hằng trong code).
  - `approvals-inbox.service.ts`: lọc nguồn theo quyền, gộp, phân trang, điền tên người gửi qua `ApprovalActorService` (module `approval-management`).
  - `RbacAccessService` đến từ module global `rbac-roles`.

## 2. Luật lọc

Một chứng từ nằm trong hộp của người xem khi đủ các điều kiện:

1. Chưa xóa và đang ở trạng thái chờ của loại đó.
2. Người duyệt được chỉ định là người xem, hoặc không chỉ định ai (chỉ áp cho loại có `approverColumn`).
3. Không do người xem tạo (chỉ áp cho loại có `creatorColumn`, tức loại cấm tự duyệt).
4. Người xem có đủ quyền duyệt của loại đó. Thiếu quyền thì service không gọi nguồn và không trả số đếm của loại đó. Không có quyền nào thì trả rỗng, không 403.

Điều kiện 2 và 3 phải khớp `assertCanDecide` và `assertNotSelfApproval` của lõi; `approval-inbox-filter.helper.spec.ts` đối chiếu trực tiếp với hai hàm này. Sửa luật nút Duyệt thì sửa cả helper.

| `docType` | Bảng | Trạng thái chờ | Người duyệt chỉ định | Cấm tự duyệt | Quyền | Lọc chi nhánh |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GARAGE_PROCUREMENT_REQUEST` | `proc_requests_garage` | `PENDING_APPROVAL` | `approver_id` | có (`created_by`) | `garage_procurement_requests` + `approve` | không |
| `GARAGE_PROCUREMENT_ORDER` | `proc_orders_garage` | `PENDING_APPROVAL` | `approver_id` | có | `garage_procurement_orders` + `approve` | không |
| `JOURNAL_ENTRY` | `journal_entries_finance` | `PENDING` | không có | không | `journal_entries` + `approve` | `branch_ids` rỗng hoặc chứa chi nhánh |
| `GARAGE_CASHFLOW_VOUCHER` | `cashflow_vouchers_garage` | `PENDING` | không có | không | `garage_cashflow` + `update` | `branch_id` |

- Lọc chi nhánh theo đúng danh sách của module gốc (header `x-erp-branch-id`, không bắt buộc). Mua hàng Garage không lọc theo chi nhánh shell.
- Phiếu thu chi Garage: `EXPECTED` (Dự chi) không tính. Loại này chưa có quyền `approve` riêng nên dùng `update`. `created_by` là chuỗi tên hoặc email nên `requesterId` luôn null, `requesterName` lấy thẳng chuỗi đó.
- Đơn mua Garage chỉ có dòng khi khóa duyệt của loại này bật (mặc định tắt, gửi là tự duyệt).

## 3. Hợp đồng HTTP

- List: `{ items: ApprovalInboxItem[], pagination, extraData: { truncatedTypes, sourceLimit } }`.
  - `items[]`: `docType`, `id`, `docNo`, `summary`, `amount` (number hoặc null), `requesterId`, `requesterName`, `branchId`, `branchName`, `submittedAt` (ISO), `approverId`.
  - Sắp `submittedAt` giảm dần. Đề nghị mua và đơn mua dùng `submitted_at`; bút toán và phiếu thu chi dùng `created_at`.
  - Phân trang gộp trong bộ nhớ: mỗi nguồn lấy tối đa 200 dòng mới nhất. `pagination.total` là số dòng lấy được; loại nào còn nhiều hơn thì nằm trong `extraData.truncatedTypes`.
- Count: `byType` và `types` chỉ gồm loại người xem có quyền duyệt. `types` rỗng thì web ẩn hộp duyệt. Số đếm là số thật, không bị cắt ở 200.

## 4. Thêm một loại chứng từ có duyệt

1. Thêm giá trị vào `ApprovalInboxDocType` và một khai báo `SqlApprovalInboxSourceConfig` trong `config/approvals-inbox.config.ts`, rồi đưa vào `APPROVAL_INBOX_SOURCES` (thứ tự là thứ tự tab trên web). Đối chiếu cột với DB thật trước khi viết.
2. Chỉ khai báo `approverColumn` khi loại đó chỉ định người duyệt, `creatorColumn` khi loại đó cấm tự duyệt và cột là uuid.
3. Thêm ca vào `sources/sql-approval-inbox.source.spec.ts`.
4. Web: thêm một dòng trong `approvalTargets.ts` của module `approvals-inbox` (erp-web) và nhãn loại ở locale.

Nguồn không đọc được bằng một câu SQL thì viết class riêng cài `ApprovalInboxSource` và thêm vào provider `APPROVAL_INBOX_SOURCE_LIST` trong `approvals-inbox.module.ts`.

## 5. Kiểm tra

- `bunx jest src/v2/modules/approvals-inbox src/v2/core/engines/approval --forceExit`
- `bun run test:smoke:approvals-inbox` (có ghi DB: tạo một đề nghị mua Garage tiêu đề `E2E-INBOX <tag>`, gửi duyệt rồi duyệt; không tự dọn). Kiểm: 401 khi chưa đăng nhập, 400 khi tham số sai, số đếm khớp danh sách, người duyệt thấy, người tạo không thấy, duyệt xong biến mất.
