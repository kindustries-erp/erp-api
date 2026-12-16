---
name: vehicle-receptions-garage
description: Module v2 phiếu tiếp nhận và bàn giao xe garage (bảng vehicle_receptions_garage, route api/v2/vehicle-receptions-garage, resource garage_vehicle_receptions), gồm checklist lần nhận/giao và ảnh tình trạng xe. Đọc trước khi sửa phiếu tiếp nhận xe hoặc nối phiếu với RO garage.
---

# 🚗 Module Tri Thức: Phiếu tiếp nhận & bàn giao xe garage (`vehicle-receptions-garage`) - Backend (`erp-api`)

## 1. Tổng quan Nghiệp vụ
- Lập phiếu khi xe vào xưởng: thông tin khách/xe, kiểm tra tình trạng (checklist), chụp ảnh theo góc; sau đó nhận xe, và khi trả xe kiểm lại lần giao.
- Vòng đời: `DRAFT → RECEIVED → DELIVERED`; hủy được từ `DRAFT` hoặc `RECEIVED` (bắt buộc lý do). `DELIVERED` và `CANCELLED` là trạng thái cuối.
- Mỗi lần kiểm (`stage`) chỉ sửa được khi đang mở: **RECEPTION khi DRAFT, DELIVERY khi RECEIVED**. Chuyển trạng thái xong thì dữ liệu lần đó bị khóa làm bằng chứng.
- `case_id` nối RO (`cases_garage`), không bắt buộc. Cấu hình checklist đọc từ module `vehicle-check-templates-garage`.
- **Một RO ↔ một phiếu tiếp nhận** (mỗi lần xe vào là một phiếu): RO đã gắn phiếu khác (chưa xóa, chưa hủy) thì không gắn thêm. Phiếu hủy không giữ chỗ.
- Tạo RO từ phiếu khi phiếu `DRAFT`/`RECEIVED` và chưa gắn RO, theo hai bước: `GET :id/case-draft` lấy dữ liệu điền sẵn cho form, người dùng sửa và thêm hạng mục, rồi `POST :id/create-case` với body form (`CreateCaseDto`). RO chỉ được tạo khi bấm Lưu. Tạo RO độc lập vẫn qua `POST /api/v2/cases-garage`.
- Bảng tiến độ xưởng (2026-12-14): phiếu chưa gắn RO hiện ở cột Tiếp nhận (`receptions` của `GET /api/v2/cases-garage/workshop/board`). `create-case` tạo RO thẳng ở `QUOTED` (`CaseCommandService.create(..., initialStatus = QUOTED)`, không gọi `updateStatus` sau vì `QUOTED → QUOTED` bị chặn 400) và đưa RO lên bảng (`trackCaseOnWorkshopBoard`), cùng transaction: thẻ tiếp nhận biến mất, xe hiện ở cột Báo giá. Gắn RO có sẵn (`POST` có `caseId` hoặc `PATCH` đổi `caseId`) chỉ đưa RO lên bảng, giữ trạng thái.
- Mã phiếu có tiền tố `TN` (`RECEPTION_NO_PREFIX`).

## 2. Database Schema & Quan hệ Dữ liệu
Migration `20261203160000-create-vehicle-receptions-garage.ts` (seed cấu hình: `…160100`, quyền: `…160200`).

| Bảng | Vai trò | Điểm chính |
|---|---|---|
| `vehicle_receptions_garage` | Header phiếu | `reception_no` unique (khi `is_deleted=false`); `status` CHECK DRAFT/RECEIVED/DELIVERED/CANCELLED; `body_type` CHECK SEDAN_4D/HATCHBACK_5D/MINIVAN; `fuel_level` 0..4 (E,1/4,1/2,3/4,F); `odometer_km >= 0`; `section_notes` jsonb (ô "Khác…" theo mã khối); `test_drive_consent` mặc định true; `received_at/by`, `delivered_at/by`, `cancelled_reason`; FK `case_id → cases_garage` ON DELETE SET NULL; soft delete `is_deleted` |
| `vehicle_reception_checks_garage` | Kết quả từng hạng mục theo `stage` | FK `reception_id` CASCADE, FK `item_id → vehicle_check_templates_garage` SET NULL; **lưu snapshot** `section_code/name`, `item_code/name`, `result_type`, `require_photo_when_ng`, `sort_order`; `stage` RECEPTION/DELIVERY; `result` null hoặc OK/NG/YES/NO/CHECKED/NA |
| `vehicle_reception_photos_garage` | Ảnh theo góc | FK `reception_id` CASCADE, `file_id → file_attachments`, `check_id → …checks` SET NULL; `angle` (mã góc Setting hoặc `OTHER`), `angle_name` snapshot, `damage_type` SCRATCH/DENT/CRACK/PAINT/BROKEN/OTHER; soft delete (`is_deleted`, `deleted_at/by`) |

Mọi bảng có `extra_data jsonb` (CHECK là object).

## 3. Cấu trúc Source Code Backend
`src/v2/modules/vehicle-receptions-garage/`
- `vehicle-receptions-garage.module.ts` (import `VehicleCheckTemplatesGarageModule`, `FileAttachmentsModule`), `vehicle-receptions-garage.service.ts` (Facade).
- `controllers/`: `vehicle-reception.controller.ts`, `vehicle-reception-photos.controller.ts`.
- `services/`: `…-query.service.ts` (list/detail/column-options), `…-command.service.ts` (tạo, sửa header, lưu checklist, `lockReception`), `…-workflow.service.ts` (nhận/giao/hủy/xóa), `…-photo.service.ts` (ảnh).
- `entities/` (3 entity + `vehicle-reception.enums.ts`), `dto/` (request, response, checks), `helpers/` (`reception-status.rules`, `reception-checklist.builder`, `section-notes.util`, `vehicle-reception.mapper`, `vehicle-reception.columns`, `vehicle-reception-file-owner.policy`).

## 4. API Endpoints & RBAC
Resource `garage_vehicle_receptions` (`ErpResource.GARAGE_VEHICLE_RECEPTIONS`), guard `JwtAuthGuard` + `CoreRbacGuard`, audit module `GARAGE_VEHICLE_RECEPTION`.

| Method | Route | Quyền | Mô tả |
|---|---|---|---|
| GET | `/api/v2/vehicle-receptions-garage` | read | Danh sách (lọc, sắp, phân trang; `{items, pagination}`) |
| GET | `…/column-options` | read | Gợi ý giá trị cột |
| GET | `…/:id` | read | Chi tiết: header, checklist, ảnh |
| POST | `…` | create | Tạo DRAFT + sinh checklist lần nhận từ Setting |
| PATCH | `…/:id` | update | Sửa header (DRAFT/RECEIVED); đổi `bodyType` chỉ khi DRAFT (sinh lại checklist, giữ kết quả cùng mã) |
| PUT | `…/:id/checks/:stage` | update | Lưu kết quả kiểm lần nhận/giao |
| POST | `…/:id/receive` | update | DRAFT → RECEIVED |
| POST | `…/:id/deliver` | update | RECEIVED → DELIVERED |
| POST | `…/:id/cancel` | update | Hủy, body `{ reason }` |
| GET | `…/:id/case-draft` | read + `garage:create` | Dữ liệu điền sẵn form tạo RO (`CreateCaseDto`); 409 nếu phiếu đã gắn RO hoặc sai trạng thái |
| POST | `…/:id/create-case` | update + `garage:create` | Body `CreateCaseDto` (form đã sửa, có thể kèm `services`): tạo RO rồi gắn `case_id`; trả chi tiết phiếu |
| DELETE | `…/:id` | delete | Xóa mềm, **chỉ phiếu nháp** |
| POST | `…/:id/photos` | update | Upload nhiều ảnh (`files`, multipart; body `stage`, `angle`, `checkId?`, `damageType?`, `note?`) |
| GET | `…/:id/photos/:photoId/url` | read | URL ký sẵn (`inline`) |
| GET | `…/:id/photos/:photoId/content` | read | Stream ảnh qua API (in/PDF, tránh CORS) |
| DELETE | `…/:id/photos/:photoId` | update | Xóa mềm ảnh khi lần kiểm còn mở |

Route tĩnh (`column-options`) khai báo trước `:id`. Ảnh chỉ nhận `jpg, jpeg, png, webp`; giới hạn theo `STORAGE_HARD_LIMITS`.

## 5. Logic Nghiệp vụ Trọng tâm
- Mọi thao tác ghi mở `dataSource.transaction` và khóa header bằng `pessimistic_write` (`lockReception`).
- **Nhận xe** (`receive`): kiểm ảnh bắt buộc theo Setting (`findMissingPhotos`): mỗi góc `is_required` phải có ảnh, mỗi hạng mục `NG` có `require_photo_when_ng` phải có ảnh; thiếu thì 400 liệt kê. Sau đó set `received_at/by` và **sinh checklist lần giao** từ kết quả lần nhận (`buildDeliveryChecks`, xóa lần giao cũ trước khi insert).
- Chuyển trạng thái sai trả `409` (`assertTransition`); sửa sai lần kiểm trả `409` (`assertCanEditStage`).
- Phiếu **snapshot tên** khối/hạng mục/góc lúc lập: đổi Setting chỉ ảnh hưởng phiếu tạo sau.
- Ảnh: file lưu qua module file (owner `GARAGE_VEHICLE_RECEPTION`, loại `ANH_XE`); ghi dòng ảnh lỗi thì xóa mềm file vừa upload (không mồ côi). Mọi thao tác theo `photoId` lọc theo `reception_id` (chặn IDOR). `angle` phải là `OTHER` hoặc góc có trong Setting.
- `caseId` phải trỏ RO tồn tại và chưa xóa (400 nếu không), và RO chưa gắn phiếu khác (409, `assertCaseFree` trong `helpers/reception-case-link.rules.ts`). Chỉ kiểm ở service, DB chưa có unique trên `case_id` (hai người gắn cùng lúc có thể lọt).
- **Tạo RO từ phiếu** (`VehicleReceptionCaseService.createCase`): một transaction, khóa phiếu, `assertCanCreateCase` (đã gắn RO hoặc sai trạng thái thì 409), gọi `CaseCommandService.create(branchId, body, actor, m)` cùng transaction, rồi gán `case_id`. Lỗi tạo RO thì rollback cả hai. Body là form người dùng gửi; server luôn ghi đè `extraData.reception` (id, mã phiếu, số km, nhiên liệu) từ phiếu, không tin giá trị client. Dữ liệu điền sẵn (`draft`) theo `helpers/reception-to-case.mapper.ts`: biển số, hãng, dòng xe, khách (`customerId`, mã, tên, SĐT), `customerRequest` → `requestDescription`, `receivedAt`. Không chép hạng mục kiểm tra NG.
- Xóa cứng không có; hủy giữ dấu vết, chỉ nháp mới xóa mềm.

## 6. Tích hợp Liên Module
- `vehicle-check-templates-garage`: `findActiveTree(bodyType, manager)` lấy cấu hình đang bật khi lập phiếu/nhận xe.
- `file-attachments-core`: owner type `GARAGE_VEHICLE_RECEPTION` (`file-owner.types.ts`), policy `VehicleReceptionFileOwnerPolicy`.
- `cases-garage`: FK `case_id`; import `CasesGarageModule` để dùng `CaseCommandService` (module đó export service này). `cases-garage` không import ngược module phiếu tiếp nhận.
- Web: nút "Tạo phiếu dịch vụ" ở row action bảng tiếp nhận và ở drawer phiếu mở form tạo RO bằng URL `open=new&fromReception=<id>` (`useCreateGarageCaseFromReception`); form (`GarageCaseCreateDrawer` bên module cases-garage) gọi `case-draft` rồi `create-case`. Lưu xong mở RO bằng `open=<caseId>`.
- `rbac-core`: resource `garage_vehicle_receptions` (đăng ký trong `erp-resource.enum.ts` và `available-resources.data.ts`); migration `…160200` sao chép quyền từ resource `garage` sang read/create/update/delete.
- Đăng ký: `src/app.module.ts`, `src/db/data-source.ts` (entity).
- **Web follow-up**: màn phiếu tiếp nhận dùng route và response `{items, pagination}` ở trên.

## 7. Quy tắc Kiểm thử
- Unit/spec trong module (workflow, command, photo, mapper, status rules, checklist builder, controller).
- Smoke trên API đang chạy: `test/smoke/vehicle-receptions-garage.smoke.mjs` (đọc `E2E_API_URL`, `E2E_PASSWORD` từ env).
- Lệnh: `bunx jest --forceExit src/v2/modules/vehicle-receptions-garage src/migrations/20261203160`, `bun run type:check`.
- Sửa schema/DTO: đối chiếu DB thật (skill `erp-gate-0-precheck`) trước khi viết.
