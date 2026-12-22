---
name: garage-procurement-requests
description: Module tri thức Đề nghị mua (Purchase Request) họ Garage trong erp-api. Chứa bảng proc_requests_garage / proc_request_lines_garage (có branch_id, branch_name), vòng đời duyệt giống họ thường, tiền tố số GDNM, quyền garage_procurement_requests, endpoint và cổng liên kết PO Garage.
---

# Module Tri Thức: Đề nghị mua (Garage)

Module `src/v2/modules/procurement-requests-garage`. Dùng chung lõi `src/v2/core/data/procurement-requests` với họ thường. Khác biệt chỉ nằm ở bảng, quyền, tiền tố số, chi nhánh và route.

## 1. Database

- Bảng `proc_requests_garage` (header) và `proc_request_lines_garage` (dòng, FK `request_id` ON DELETE CASCADE).
- Migration: `20261105101000-CreateGarageProcurementTables.ts`.
- Cột giống họ thường (xem [`erp-procurement-requests`](../erp-procurement-requests/SKILL.md) mục 1), cộng thêm:
  - Header: `branch_id` (uuid), `branch_name`.
- CHECK giống họ thường: `line_type IN ('GOODS','SERVICE')`, `0 <= qty_ordered <= qty_requested`.
- Chỉ mục theo chi nhánh trên header.

## 2. Vòng đời và duyệt

Giống hệt họ thường: `DRAFT → PENDING_APPROVAL → APPROVED → CLOSED / CANCELLED`, cộng `REJECTED` (từ chối, xem mục 9), `ordering_status` suy ra từ dòng, sửa dòng chỉ ở DRAFT.

- `approve` cần `APPROVE`, `reject` cần `REJECT`, chặn tự duyệt, lý do bắt buộc khi reject/cancel/close.
- Nhật ký `approval_events_management` với `doc_type = GARAGE_PROCUREMENT_REQUEST`.
- Số phiếu: tiền tố `GDNM`.

## 3. Chi nhánh

- `POST`: `branchId` (UUID) **tùy chọn**, có thể bỏ trống (`null`/không gửi). `branchName` tùy chọn.
- Chi nhánh là một giá trị (không mảng). Cột `branch_id` nullable từ đầu, không cần migration khi đổi sang tùy chọn.
- `GET /` lọc theo `branchId` nếu có. `findOne` không lọc chi nhánh, chỉ theo `id` và `is_deleted = false`.

## 4. Endpoint (`/api/v2/procurement-requests-garage`)

Cùng bộ endpoint với họ thường: `POST /`, `GET /`, `GET /:id`, `GET /:id/approval-events`, `GET /:id/po-draft`, `PATCH /:id/lines`, `POST /:id/submit|recall|approve|reject|cancel|close`.

**Response & nhật ký (cập nhật 2026-11-07)**:
- Khối duyệt thống nhất `approval` (xem mục "Response duyệt" cuối file). Không còn key phẳng `approverEmail`/`approvedBy`/`rejectReason`... Response trả cả `createdBy` (id người tạo, để nhận diện người tạo khi duyệt) và `createdByEmail` (để hiển thị).
- `ApprovalEventResponseDto` (`GET /:id/approval-events`) có thêm `actorName` (họ tên nhân viên) và `actorEmail`, resolve bởi `ApprovalActorService`. Không có `id` nội bộ của nhật ký.
- `TABLE_COLUMNS` (`procurement-request-table.constants.ts`): `createdBy`/`created_by` và `approver` lọc, sắp xếp và liệt kê option theo email (subselect `core_users.email`), không theo UUID.
- Module import `ApprovalManagementModule` (`src/v2/modules/approval-management`); module này tự đăng ký `UsersManagement` để `ApprovalActorService` inject được (xem `approval-actor-wiring.spec.ts`).

Quyền resource: `garage_procurement_requests`. Seed từ `garage_purchase_orders` (read/create/update/delete; quyền cũ đã gỡ ở migration `20261106100000`).

## 5. Liên kết với PO Garage

- Cổng `GARAGE_PROCUREMENT_REQUEST_LINK` (Symbol) do `GarageProcurementRequestLinkAdapter` (module `garage-procurement-orders`) cài đặt, trỏ vào `GarageProcurementRequestOrderingService` của module này.
- PO Garage chỉ nhận đề nghị Garage. Đề nghị họ thường không dùng được cho PO Garage, và ngược lại.

## 6. Tests

`procurement-request.controller.spec.ts` (RBAC, có test `approvalEvents`/`poDraft` READ), `procurement-requests.service.spec.ts` (facade).

## Liên quan

- PO Garage: [`garage-procurement-orders`](../garage-procurement-orders/SKILL.md)
- Họ thường: [`erp-procurement-requests`](../erp-procurement-requests/SKILL.md)

## 8. Cập nhật 2026-11-05: sửa đầu đề nháp

- `PATCH /api/v2/procurement-requests-garage/:id`: sửa `requestDate`, `neededDate`, `title`, `remarks` khi còn DRAFT (lõi `updateHeader`, khóa header, `assertLinesEditable`).
- Chi nhánh (`branchId`, `branchName`, đều nullable) sửa được khi DRAFT, gửi `null` để bỏ trống. Override `updateHeader` trong `procurement-request-command.service.ts`: nếu chi nhánh thực sự đổi và đề nghị đã có đơn mua tham chiếu (kể cả đơn đã xóa mềm) thì trả `409 Conflict`. Không đổi thì không kiểm tra.
- DTO: `UpdateProcurementRequestHeaderDto`. Spec: `core/procurement-requests/services/abstract-purchase-request-header.spec.ts`.
- `GET /:id/po-draft` trả phần còn lại chưa đặt (`qtyRemaining`) để điền sẵn PO. Web dùng khi "Tạo PO từ PR".

## 9. Cập nhật 2026-11-05: PR không tự đóng

- Đặt đủ số lượng chỉ ghi `orderingStatus = FULL`; PR giữ `status = APPROVED`. Không còn tự chuyển `CLOSED`, không còn tự mở lại khi trả số lượng.
- `CLOSED` chỉ do người dùng bấm Đóng (bắt buộc lý do). Hủy hoặc xóa nháp PO trả số lượng: `orderingStatus` về `PARTIAL`/`NONE`, `status` không đổi.
- Web: ẩn "Tạo PO" khi `APPROVED` và `FULL`; nút Đóng vẫn có. Migration `20261105105000` đưa các PR tự đóng cũ về `APPROVED`.

## 10. Xóa mềm và xóa cứng (2026-11-05)

- `DELETE /api/v2/procurement-requests-garage/:id`: xóa mềm nháp. Quyền `DELETE`. Chặn khi không phải `DRAFT` hoặc còn số lượng đang được đơn mua giữ.
- `DELETE /api/v2/procurement-requests-garage/:id/permanent`: xóa cứng nháp. Quyền `PURGE` (chỉ admin). Chặn khi còn đơn mua tham chiếu, kể cả đơn đã xóa mềm (khóa ngoại RESTRICT). Xóa dòng rồi đầu đề; lịch sử duyệt được giữ.
- Chính sách và điều kiện chung: `.agents/workflows/erp-api-structure.md` mục "Chính sách xóa".

## 11. Khóa duyệt và chọn người duyệt (2026-11-06)

- Khóa bật/tắt nằm ở BE, không có UI: bảng `approval_settings_management`, `doc_type = GARAGE_PROCUREMENT_REQUEST`, mặc định **bật**. Đọc: `GET /api/v2/approval-config/garage-procurement-requests/setting` (đăng nhập là đọc được). Đổi: `PATCH` cùng path (quyền `admin_users:update`).
- Khóa **bật**: `POST /:id/submit` nhận body `{ approverId }` (bắt buộc). Người duyệt phải ACTIVE, có `APPROVE` và `REJECT` trên `garage_procurement_requests`, khác người gửi. Lưu `approver_id` (cột mới trên `proc_requests_garage`). Chỉ đúng người đó approve/reject được, người khác nhận 403. Recall về DRAFT xóa `approver_id`. Reject chuyển REJECTED (xem mục 9).
- Khóa **tắt**: submit tự duyệt trong cùng transaction, ghi event `AUTO_APPROVED`, không cần người duyệt.
- Danh sách người duyệt: `GET /api/v2/approval-config/garage-procurement-requests/approvers` (loại người đang gọi).
- Logic thuần dùng chung ở `src/v2/core/engines/approval` (`approval.engine.ts`, `approval-gate.helper.ts`); service cụ thể (`approval-settings.service.ts`, `approver-directory.service.ts`) và factory `createApprovalConfigController` ở `src/v2/modules/approval-management`; module chỉ khai báo `docType` và resource.
- Migration: `20261106110000-AddApprovalSettingsAndApprover.ts`.
- Thông báo (2026-11-09): `services/procurement-request-notifier.service.ts` gọi sau transition thành công (facade `procurement-requests-garage.service.ts`). Gửi duyệt có người duyệt → báo `approverId` (`target.action = APPROVE`). Duyệt / từ chối → báo người tạo (`target.action = VIEW`, từ chối kèm lý do). Khóa tắt (AUTO), không có người duyệt, hoặc người thao tác trùng người nhận → không gửi. Đích: `PROCUREMENT_REQUEST_GARAGE`. Lỗi gửi chỉ log, không làm hỏng transition.

## Response duyệt: khối `approval` (2026-11-08)

- Header PR/PO (list, detail, kết quả transition) trả `approval`: `{ approverId, approverEmail, submit, approve, reject, cancel, close, issue }`. Mỗi bước là `{ by, byEmail, at, reason? }` hoặc `null` khi chưa xảy ra. PR không có `issue`. `reason` chỉ có ở reject/cancel/close.
- Danh sách (`GET /`) trả `{ items, pagination: { page, pageSize, total, totalPages }, summaries }`. `summaries` theo `summary_keys` (helper `applyListSummaries`): `estimatedTotal` trả `{ total, pageSubtotal, cumulative }`; key ngoài whitelist trả `null`; không gửi `summary_keys` thì `{}`. Web hiển thị ở cột `estimatedTotal`. `estimatedTotal` có trong `TABLE_COLUMNS` nên lọc số được.
- `approverEmail` = người đã duyệt; chưa duyệt thì người được giao (`approvedBy ?? approverId`).
- Đã bỏ key phẳng (breaking, web đã sửa cùng đợt). PR: `submittedBy, approvedBy, approverId, approverEmail, rejectedBy, rejectReason, cancelReason, closeReason`. PO: `approverId, rejectReason, cancelReason, closeReason`.
- `closed_by` (migration `20261108130000`) ghi người đóng; tự đóng khi đủ hàng giữ `null`.
- Email resolve theo lô qua `resolveApprovalEmails` (approval-core), một lần cho cả trang, không N+1.
- Mapper dùng chung: `toApprovalSummary` (`core/approval-core/helpers/approval-summary.mapper.ts`).

## extraData (JSON tùy biến, 2026-11-08)

- **DB**: cột `extra_data jsonb NOT NULL DEFAULT '{}'` (CHECK: object) trên: `proc_requests_garage`, `proc_request_lines_garage`. Migration `20261108120000-add-extra-data-to-v2-tables.ts`. Dữ liệu cũ là `{}`.
- **DTO**: field `extraData?: Record<string, unknown>` (`@ExtraDataField()`, base-core). Không gửi thì không đổi.
- **Ghi**: tạo mặc định `{}`. Sửa header merge cấp 1 (`null` xóa key). Dòng chứng từ ghi theo payload, không merge.
- **Giới hạn**: 16 KB, sâu 5 cấp, key ≤ 64 ký tự, cấm `__proto__`/`constructor`/`prototype` (400 qua `RejectUnsafeExtraDataPipe` và service).
- **Response**: luôn có `extraData` (object).

## Lọc phiếu đã xóa mềm (`deleted`)

- **Query**: `GET /api/v2/procurement-requests-garage?deleted=only` chỉ trả phiếu `isDeleted = true`. Thiếu tham số thì giữ `isDeleted = false`. Giá trị khác `only` bị DTO từ chối (`@IsIn(['only'])`).
- **Gợi ý cột**: `GET .../column-options?deleted=only` áp dụng cùng điều kiện. Số liệu `summaries` của list tự khớp vì cùng query builder.
- **Xóa cứng phiếu đã xóa mềm**: `lockHeader(manager, id, includeDeleted=true)` trong `hardDeleteDraft` (cả PR và PO), không còn 404 với phiếu đã xóa mềm. Với PO, không trả lại số lượng giữ lần nữa vì `softDeleteDraft` đã trả (`if (!header.isDeleted) releaseHeldQty`).
- **Quyền**: `deleted=only` chỉ dùng quyền đọc danh sách; xóa cứng vẫn yêu cầu `PURGE` ở controller (`DELETE :id/permanent`).
- **Không có restore**: chưa có endpoint khôi phục phiếu đã xóa mềm.

- **Đã xử lý trước đó (409)**: `approval.engine` `resolveTransition` trả `ConflictException` với body `{ code: 'INVALID_STATUS_TRANSITION', message, action, currentStatus }`. Web dùng `code` và `currentStatus` để hiện modal "đã xử lý" thay vì toast chung. Message giữ nguyên để tương thích ngược.

## 9. Cập nhật 2026-11-11: từ chối → REJECTED và nhân bản

- Từ chối (`reject`) chuyển `PENDING_APPROVAL → REJECTED` (trước đây về DRAFT). REJECTED là trạng thái khóa: không có action nào chuyển đi từ REJECTED. Chỉ xem chi tiết, lịch sử duyệt và nhân bản.
- Nhân bản: `POST /:id/clone` (quyền CREATE) tạo nháp mới từ phiếu REJECTED hoặc CANCELLED. Copy đầu đề và dòng, không copy trạng thái duyệt hay lý do. Gán `cloned_from_id` trỏ về phiếu gốc (cột mới, nullable, migration `20261111100000-add-cloned-from-to-procurement`, không backfill). Phiếu ở trạng thái khác → 409 `ConflictException`. Không tồn tại → 404.
- Lõi `cloneDraft` nằm ở `abstract-*-command.service.ts` và dùng chung cho ERP và Garage. Garage giữ `branchId`/`branchName` khi nhân bản.
- PO: reject cũng trả số lượng đã giữ về PR nguồn (như cancel). Trước đó reject không trả, đã sửa trong lõi PO. Nhân bản PO giữ `requestId`/`requestLineId` để `createDraft` giữ lại số lượng PR.
- PR nhân bản không copy `orderingStatus` (luôn `NONE`).
- Spec: `abstract-*-clone.spec.ts` (quy tắc clone, 409/404, REJECTED là trạng thái cuối, PO reject trả số lượng PR).

## Cập nhật 2026-11-11: thu hồi

- Thu hồi (`recall`) chỉ người tạo (lõi `procurement-requests-core`); người duyệt/người khác nhận 403. Áp dụng cho cả họ thường (`/api/v2/procurement-requests-erp`, `/api/v2/procurement-orders-erp`).

## 13. Cập nhật 2026-11-12: lưu và gửi duyệt một bước (save-and-submit)

- Endpoint mới: `POST /api/v2/procurement-requests-garage/save-and-submit` (tạo) và `PATCH /api/v2/procurement-requests-garage/:id/save-and-submit` (sửa nháp, kèm dòng). Body là DTO tạo/sửa + `approverId?` (bắt buộc khi khóa duyệt bật).
- Điều phối qua `GarageProcurementRequestFlowService.saveAndSubmit` (kế thừa `AbstractFlow`, response giữ nguyên): lưu rồi gửi duyệt trong MỘT transaction, lỗi gửi duyệt rollback cả phần lưu, không để lại nháp mồ côi. Thông báo gửi sau commit.
- Quyền: tạo cần CREATE + UPDATE; sửa cần UPDATE (AND semantics).
- Command lõi nhận `manager?` tùy chọn (không truyền thì giữ hành vi cũ).
- Endpoint cũ `POST /` và `POST /:id/submit` giữ nguyên.

## 14. Cập nhật 2026-11-12: PO liên quan trên danh sách

- `GET` danh sách đề nghị trả thêm `relatedOrders: [{ id, orderNo, status }]` cho mỗi dòng: các PO đã sinh từ đề nghị, bỏ PO đã xóa mềm, sắp `createdAt` tăng dần.
- Tra cứu bằng `GarageProcurementRequestOrderRefService.forRequests(ids)` (`services/garage-procurement-request-order-ref.service.ts`): một query `IN` cho cả trang, không N+1. Module chỉ đăng ký entity PO (`GarageProcurementOrder`), không import module PO.
- Chi tiết (`findOne`) không điền `relatedOrders` (để `undefined`). Web coi thiếu field là rỗng.

## 15. Cập nhật 2026-11-12: lọc và gợi ý cột Đơn mua liên quan

- Cột `relatedOrders` có lọc (`column_filters`, `column_search`, `column_operators`) và gợi ý giá trị (`column-options`, `column=relatedOrders`). Không có sắp xếp theo cột này.
- Quan hệ 1-N nên lọc theo "có ít nhất một PO khớp" bằng `EXISTS` (blank = `NOT EXISTS`). Logic nằm ở `helpers/related-order-filter.helper.ts`; không khai báo trong `TABLE_COLUMNS`, và util `table-query` giữ nguyên.
- Gợi ý lấy số PO còn hiệu lực (`isDeleted = false`) thuộc các đề nghị khớp bộ lọc cột khác (cascading), qua `findTableColumnOptions` trên bảng PO (`o.orderNo`).
- Spec: `services/procurement-request-query.service.spec.ts` (EXISTS khi lọc).

## 16. Cập nhật 2026-11-14: thông báo thu hồi và hủy

- Thu hồi (`recall`) và hủy (`cancel`) chỉ báo người duyệt khi phiếu đang `PENDING_APPROVAL` (đang chờ duyệt). Người duyệt nhận thông báo: thu hồi → `INFO`, `extraData.event = RECALLED`, tiêu đề "Đề nghị mua đã được thu hồi"; hủy → `WARNING`, `extraData.event = CANCELLED`, nội dung kèm lý do nếu có. Target `VIEW`.
- Chụp người duyệt và trạng thái trước khi chuyển: facade gọi `GarageProcurementRequestQueryService.findApprovalSnapshot(id)` (chỉ với `recall`/`cancel`) vì `recall` xóa `approver_id`. Snapshot truyền xuống notifier dưới dạng `previousApproverId` và `previousStatus`. Lõi `abstract-purchase-request-command` không đổi.
- Không gửi khi: người thao tác trùng người duyệt, không có người duyệt, hoặc phiếu không ở `PENDING_APPROVAL` (ví dụ hủy từ APPROVED).
- Test: unit `procurement-request-notifier.service.spec.ts`, `procurement-requests.service.spec.ts`, `procurement-request-query.service.spec.ts`. Smoke: `bun run test:smoke:recall-cancel` (submit → recall → submit → cancel, kiểm inbox người duyệt; TOTAL 17, FAILED 0 trên staging).

## 17. Cập nhật 2026-11-15: ma trận quyền cho hủy và xóa; người duyệt chỉ duyệt/từ chối
- Hủy (`cancel`) và xóa mềm nháp (`DELETE`) không kiểm người tạo ở lõi. Quyền do guard RBAC theo ma trận: hủy cần `UPDATE`, xóa cần `DELETE`. Route, DTO, `PURGE` (`:id/permanent`) không đổi.
- Người duyệt được chỉ định (`approverId`, khác người tạo) chỉ được approve/reject. Lõi `assertApproverOnlyDecides` (`core/approval-core/approval.engine.ts`) chặn các hành động khác với 403 "Người duyệt chỉ được duyệt hoặc từ chối chứng từ của người tạo". Bật ở Garage bằng `restrictApproverToDecision = true` trong `procurement-request-command.service.ts`; lõi mặc định tắt, ERP thường giữ hành vi cũ.
- Gửi duyệt và thu hồi vẫn chỉ người tạo (`assertCreatorOnly`), áp cho mọi họ (`/api/v2/procurement-requests-erp` cũng vậy).
- Tài khoản không có `DELETE` trên staging nhận 403 từ guard (`Bạn không có quyền thực hiện thao tác này`), đây là cấu hình quyền có sẵn.
- Smoke `test/smoke/procurement.smoke.mjs`: người duyệt hủy → 403; người duyệt xóa nháp của người tạo → 200 (có `DELETE`). Kết quả 2026-11-15: TOTAL 47, FAILED 0.
## Hợp đồng phân trang chuẩn v2 (pagination)

- List trả `{ items, pagination, summaries? }`; `pagination` = `{ page, pageSize, total, totalPages, next, previous }` (`next`/`previous` là số trang hoặc `null`). Không còn key phẳng `total`/`page`/`totalPages` ở cấp gốc.
- Column-options trả `{ items: { label, value }[], pagination }`. Dựng bằng `findTableColumnOptions` hoặc `emptyOptionsPage` (`src/common/utils/table-query`).
- Builder: `buildPagination` / `toPagedList` / `toPaginatedResult` (`src/common/utils/paginated-result.ts`). DTO Swagger: `PaginationMetaDto`, `ColumnOptionsResponseDto`.
- Web phải đọc `res.pagination.*`. Xem web `src/v2/shared/utils/v2FetchOptionsAdapter.ts`.

## 18. Cập nhật 2026-11-23: chi nhánh liên kết + sửa tên cục bộ (link-override)

- Pilot của lõi `link-override-core` (xem `erp-api-structure/references/v2-module.md` mục 5d). `branch_id` là FK logic (không ràng buộc DB); `branch_name` là giá trị hiệu lực, sửa được mà KHÔNG ghi `branches_management`.
- Cột mới (migration `20261123100000-add-link-override-procurement-requests-garage`): `source_snapshot` (`{ branchName }` do server lập) và `overrides` (`{ branchName: true }`), jsonb default `'{}'`. Backfill chỉ dòng có `branch_name`; dòng cũ lập snapshot lười ở lần sửa đầu.
- `POST` và `PATCH :id`: chọn/đổi `branchId` thì server đọc chi nhánh và lập snapshot (tên thuần `branches_management.name`); `branchId` không tồn tại trả 404 (trước đây không kiểm). Gửi `branchName` khác snapshot thì đánh dấu đã chỉnh; gửi đúng snapshot thì bỏ cờ. Giữ 409 khi đổi `branchId` của PR đã có PO; sửa `branchName` thì không chặn.
- Endpoint mới (quyền `UPDATE`, chỉ khi DRAFT): `POST :id/links/:field/revert` (về snapshot, không gọi nguồn) và `POST :id/links/:field/refresh` (đọc lại chi nhánh). `field` hợp lệ hiện chỉ `branchName`, khác trả 400. Response có `overriddenFields` và `sourceSnapshot`.
- Web: drawer dùng `V2LinkedField` (`ProcurementBranchLinkedField`, hook `useProcurementRequestBranchLink`); API client `createProcurementApi(..., { supportsLinkOverride: true })` có `refreshLink` (không có `revertLink`: khôi phục theo nguồn làm ở client). Ô tên điền TÊN THUẦN, không phải nhãn "mã — tên".
- Smoke: `bun run test:smoke:link-override` (24 kiểm tra). E2E web: `bun run e2e:garage-link-override` (17 kiểm tra, trong `erp-web`).

## 19. Cập nhật 2026-12-08: dòng hàng tùy chọn, tệp đính kèm, luật gửi duyệt

- Dòng hàng không bắt buộc (`allowEmptyLines = true`; DTO `lines` là tùy chọn). Đề nghị không dòng: PO tạo từ đó nhập dòng tự do (không có `requestLineId`), đề nghị chuyển `orderingStatus = FULL`; hủy/xóa PO thì về `NONE`.
- Đính kèm: `:id/attachments` (GET, POST, `:attachmentId/download-url`, `:attachmentId/content`, DELETE), owner `GARAGE_PROCUREMENT_REQUEST`, tối đa 5 tệp, chặn khi `CANCELLED`/`CLOSED`. Tải lên và xóa cần quyền `UPDATE`.
- Gửi duyệt bắt buộc `title` và `neededDate` không trước `requestDate` (`assertSubmittable`), áp dụng cả gửi từ danh sách. Lưu nháp không đổi.
- Gửi duyệt còn bắt buộc ≥ 1 tệp còn hiệu lực (loại bất kỳ), đếm trong cùng transaction. Vì vậy `POST save-and-submit` cho đề nghị mới luôn trả 400. Loại tệp: `HOA_DON`, `BANG_KE`, `HOP_DONG`, `KHAC`.

## 20. Cập nhật 2026-12-08: số đếm trên danh sách và thống kê tab

- `GET /` trả thêm `attachmentCount`, `lineCount` mỗi dòng (truy vấn gộp theo id của trang). Cột `approvedAt` lọc và sắp xếp được.
- `GET /stats` (READ): `total`, `byStatus`, `byOrderingStatus`, `awaitingMyApproval`, `estimatedTotal`. Chỉ tính phiếu chưa xóa; tổng tiền bỏ `CANCELLED`/`REJECTED`. Helper `common/utils/count-by.ts`.

## Chi nhánh mặc định (2026-12-20, module Plane `garage-stock-accounting`, KINDU-5558..5561)

- Tạo mới không gửi `branchId` (hoặc gửi `null`) thì server điền chi nhánh garage mặc định và `branchName` (`resolveGarageBranch`, skill `branches-core`). Vẫn sửa được khi còn nháp.
