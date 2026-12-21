# Ô "Chi nhánh mặc định của garage" và chi nhánh trong chi tiết phiếu dịch vụ (erp-api + erp-web)

Track: T2 (module V2). Riêng trang Danh mục Chi nhánh là trang V1 đang dùng chính thức, chỉ gắn thêm một ô, không tách file.
Structure: /erp-ui-structure cho phần web; API chỉ thêm một endpoint nên không tách service.
Consistency Check: đạt.
Slug bản chốt: `erp/erp-api/.agents/plans/garage-default-branch-setting/implementation_plan.md`

## Context

Garage nhận chi nhánh mặc định từ biến máy chủ `GARAGE_DEFAULT_BRANCH_CODE` (trống thì lấy mã `PQ`). Muốn đổi phải sửa env và khởi động lại API. Đổi mã chi nhánh `PQ` thành mã khác thì garage báo lỗi. Ngoài ra, chi tiết phiếu dịch vụ không cho biết phiếu thuộc chi nhánh nào, dù kho và bút toán đều đi theo chi nhánh đó.

Sau khi làm: admin chọn chi nhánh mặc định ngay trên trang Danh mục Chi nhánh, có hiệu lực không cần khởi động lại; mở phiếu dịch vụ là thấy chi nhánh.

## 🔎 Tiền lệ trên Plane

| Item | State | Liên quan |
| :--- | :--- | :--- |
| KINDU-5607 E2E và hướng dẫn chi nhánh mặc định garage | Done | Việc trước đó; script E2E được mở rộng ở plan này |

Đề xuất: tạo mới, nối tiếp Module `garage-stock-accounting` thành Story 5, dùng Cycle hiện có của module.

## Tiêu chí chấp nhận

| AC | Nội dung | Task |
| :--- | :--- | :--- |
| AC-1 | Trang Danh mục Chi nhánh có ô chọn, hiện đúng chi nhánh đang áp dụng | 2.1.2, 3.1.1 |
| AC-2 | Đổi ô này thì đơn mua và phiếu dịch vụ tạo sau đó điền sẵn chi nhánh mới, không cần khởi động lại API | 2.1.1, 3.1.1, 4.1.1 |
| AC-3 | Đổi mã `PQ` không làm garage lỗi; không khóa hay xóa được chi nhánh đang là mặc định | 1.1.1, 2.1.1, 2.1.3 |
| AC-4 | Người không có quyền chỉ xem, API trả 403 khi cố đổi | 2.1.2, 3.1.1 |
| AC-5 | Chi tiết phiếu dịch vụ có dòng Chi nhánh | 3.2.1 |

## User Review: mặc định em đang dùng

1. **Vị trí:** thanh công cụ trang **Danh mục Chi nhánh**. Một ô chọn duy nhất, không thêm vào form từng chi nhánh, vì cả hệ thống chỉ có một chi nhánh mặc định.
2. **Quyền đổi:** quyền sửa **Cấu hình kế toán** (`ACCOUNTING_CONFIGS`, UPDATE), vì ô này quyết định chứng từ vào tài khoản con nào. Các thao tác khác trên trang chi nhánh giữ nguyên quyền hiện tại.
3. **Chỉ ảnh hưởng chứng từ mới.** Chứng từ đã lưu chi nhánh không đổi. Chứng từ cũ còn **trống** chi nhánh được hiểu theo mặc định lúc xử lý, nên sẽ đổi theo. Phiếu dịch vụ và phiếu nhập trên `erp_demo` không còn bản ghi trống; staging và production phải chuyển chứng từ trống về PQ trước khi đổi ô này.
4. **Chi nhánh trong chi tiết phiếu chỉ xem.** Đổi chi nhánh của phiếu đã tạo kéo theo kho và bút toán nên không làm ở đây.
5. **Env vẫn là dự phòng:** chưa chọn trên màn hình thì lấy env, rồi tới `PQ`.

**Ngoài phạm vi:** màn hình liên kết đơn vị KGara với chi nhánh; đổi chi nhánh trên phiếu đã tạo; staging và production.

## Thiết kế

```mermaid
graph LR
  UI["Ô chọn ở Danh mục Chi nhánh"] -->|PUT garage-default| API[ErpBranchController]
  API --> DB[("branches_management.is_garage_default")]
  DB --> R[resolveGarageBranch]
  R --> F["Form đơn mua, phiếu dịch vụ (GET garage-default)"]
  R --> S["Phiếu nhập, xuất, điều chỉnh, hóa đơn"]
```

- **DB:** cột `is_garage_default boolean not null default false` trên `branches_management`, unique index một phần để tối đa một chi nhánh được chọn. Cột khai báo ở entity của module, không đưa vào lõi `core/platform/branches` (lõi không chứa tên module).
- **Đọc:** `resolveGarageBranch` ưu tiên chi nhánh có cờ, không có thì theo mã env hoặc `PQ`. Mọi nơi đang gọi helper này tự nhận hành vi mới, không phải sửa.
- **Ghi:** `PUT /api/v2/branches/garage-default`, body `{ branchId: uuid }`, trả `{ id, name }` giống GET. Đổi cờ trong một transaction. Chi nhánh không tồn tại hoặc ngưng hoạt động thì 400.

## Task

Đường dẫn API tính từ `erp/erp-api/src/`, web từ `erp/erp-web/src/`.

### Phase 1: DB

- **1.1.1** Migration (đủ `up`/`down`) và spec, thêm cột vào `v2/modules/branches-management/entities/branch-management.entity.ts`. `up` đánh dấu sẵn chi nhánh đang hoạt động có mã theo env hoặc `PQ`, nên hành vi không đổi sau khi chạy. Mẫu: `migrations/20261220100000-account-dimensions.ts`.
  - Verify: jest spec migration; chạy `up`, `down`, `up` trên `erp_demo` sau khi báo `current_database()`.

### Phase 2: API

- **2.1.1** `helpers/garage-branch.helper.ts`: ưu tiên cờ, sau đó tới mã; sửa thông báo lỗi để chỉ người dùng tới trang Danh mục Chi nhánh. Verify: jest `garage-branch.helper`.
- **2.1.2** DTO, `setGarageDefault` ở command service và facade, endpoint `PUT garage-default` đặt trước `:id`, guard quyền riêng cho endpoint này. Verify: jest command service, `erp-branch.routes`, `branches-management.di` (gồm 400, 403, đổi cờ chỉ còn một).
- **2.1.3** Chặn 409 khi ngưng hoạt động hoặc xóa chi nhánh đang là mặc định, làm ở `BranchManagementCommandService` (ghi đè `update` và `remove` của lõi). Verify: jest command service.

### Phase 3: Web

- **3.1.1** Component mới `modules/branches/components/GarageDefaultBranchField.tsx` kèm test, hàm đọc và ghi trong `modules/branches/api/branchApi.ts`, gắn vào `pages/SettingsBranch.tsx` qua prop `extraActions` có sẵn.
  - Dùng lại `Combobox` và `ConfirmModal` ở `shared/components`. Danh sách chỉ gồm chi nhánh đang hoạt động.
  - Chọn xong hiện xác nhận: "Đơn mua và phiếu dịch vụ tạo mới sẽ điền sẵn <chi nhánh>. Chứng từ đã lưu không đổi."
  - Lưu xong làm mới query `["v2-branches", "garage-default"]` để form garage nhận ngay. Người khác đang mở sẵn trang nhận giá trị mới trong tối đa 5 phút.
  - Không có quyền thì ô bị khóa. Chuỗi hiển thị thêm vào `core/locale/settings/thietlap/vi.ts` và `en.ts`.
- **3.2.1** `v2/core/cases-garage/components/garage-case-side-panel/garage-case-general-info/GarageCaseGeneralInfo.tsx`: luôn có dòng **Chi nhánh** ngay dưới Số chứng từ. Form tạo dùng ô chọn như cũ, chi tiết hiện `record.branchName`, trống thì "—". API chi tiết đã trả sẵn `branchName` nên không sửa API. Cập nhật test và story.

### Phase 4: QC

- **4.1.1** Mở rộng `e2e/garage-branch-flow.e2e.mjs`:
  - Đổi mặc định sang Lê Văn Lương trên màn hình, mở form phiếu dịch vụ thấy điền sẵn Lê Văn Lương, rồi đổi lại.
  - Kiểm dòng Chi nhánh trong chi tiết phiếu.
  - Trả lại giá trị ban đầu ở `finally`, kể cả khi script lỗi giữa chừng.
- **4.1.2** Cập nhật hướng dẫn `HUONG-DAN-CHI-NHANH-GARAGE.md` (bỏ câu "chưa có màn hình", thêm ảnh), skill `branches-core` và `cases-garage`, chú thích trong `.env.example`; kiểm note AFFiNE liên quan.
- **4.1.3** `bun run type:check` hai repo và `/erp-local-changes-audit`. Commit và push chỉ khi anh yêu cầu, gồm cả script E2E và skill đang chưa commit từ lần trước.

## Verification

1. Từng task chạy spec của file đã sửa (`bunx jest <file>`, `bunx vitest related <file> --run`).
2. Chạy API và web trên cổng tạm với `erp_demo`, tài khoản `ai-test-*`, rồi chạy `garage-branch-flow` và `garage-stock-scenarios`. Cả hai phải PASS.
3. Truy vấn sau E2E: đúng một chi nhánh có cờ và là `PQ`; không còn dữ liệu thử.

## Rollback

`down` xóa cột và index, garage quay về lấy theo env hoặc `PQ`. Chứng từ đã lưu không bị ảnh hưởng.

## ⏸️ Session Checkpoint

- **Plane**: Story 5 KINDU-5615, task KINDU-5616..5624.
- **Đã xong** (2026-12-20): DB, API, web, E2E `garage-branch-flow` và `garage-stock-scenarios` PASS trên `erp_demo`, hướng dẫn và skill.
- **Commit**: cả hai repo trên `erp-master`, 2026-12-20. `.agents/plans/reconciliation-core/wip/` không thuộc việc này.
- **Trước khi đổi mặc định ở staging/production**: điền chi nhánh cho chứng từ garage còn trống.
