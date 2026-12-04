---
name: vehicle-check-templates-garage
description: Module v2 Setting checklist phiếu tiếp nhận xe garage (bảng vehicle_check_templates_garage, route api/v2/vehicle-check-templates-garage, resource garage_vehicle_check_templates): cây khối, hạng mục và góc chụp ảnh theo kiểu thân xe. Đọc trước khi sửa cấu hình checklist hoặc khi module phiếu tiếp nhận cần đọc cấu hình.
---

# 🧾 Module Tri Thức: Setting checklist tiếp nhận xe garage (`vehicle-check-templates-garage`) - Backend (`erp-api`)

## 1. Tổng quan Nghiệp vụ
- Cấu hình dạng cây dùng để sinh checklist và danh sách góc chụp khi lập phiếu tiếp nhận (skill `vehicle-receptions-garage`).
- Ba loại dòng (`kind`): `SECTION` (khối kiểm tra), `ITEM` (hạng mục trong khối), `PHOTO_ANGLE` (góc chụp, ở gốc, không có cha).
- Kiểu kết quả của khối (`result_type`): `OK_NG`, `YES_NO`, `CHECK` (đánh dấu, ví dụ đèn cảnh báo). Kết quả hợp lệ theo kiểu: OK_NG → OK/NG/NA; YES_NO → YES/NO/NA; CHECK → CHECKED/NA (`RESULTS_BY_TYPE`).
- `body_types text[]` giới hạn dòng áp dụng cho kiểu thân xe (`SEDAN_4D`, `HATCHBACK_5D`, `MINIVAN`, tương ứng 3 sheet mẫu Excel); mảng rỗng = mọi kiểu.
- Đổi cấu hình **chỉ ảnh hưởng phiếu tạo sau** (phiếu lưu snapshot tên).

## 2. Database Schema
Migration `20261203160000` (tạo bảng) và `20261203160100` (seed cấu hình mặc định, `is_system = true`).

`vehicle_check_templates_garage`: `kind`, `parent_id` (FK tự tham chiếu), `code`, `name`, `result_type`, `allow_other_note` (ô "Khác…"), `body_types[]`, `icon`, `default_result`, `require_photo_when_ng`, `is_required` (với góc chụp: bắt buộc có ảnh khi nhận xe), `sort_order`, `is_active`, `is_system`, `created_by/updated_by`, `extra_data`, `is_deleted`.

Ràng buộc:
- CHECK `kind IN (SECTION, ITEM, PHOTO_ANGLE)`.
- CHECK `(kind = 'ITEM') = (parent_id IS NOT NULL)`: chỉ ITEM có cha.
- CHECK `kind <> 'SECTION' OR result_type IN (OK_NG, YES_NO, CHECK)`.
- Unique `(kind, COALESCE(parent_id, 0-uuid), code)` khi `is_deleted = false` (mã trùng ở cùng cấp trả `409`).

## 3. Cấu trúc Source Code
`src/v2/modules/vehicle-check-templates-garage/`: `vehicle-check-templates-garage.module.ts`, `vehicle-check-templates-garage.service.ts`, `controllers/vehicle-check-template.controller.ts`, `dto/vehicle-check-template.dto.ts`, `entities/` (entity + enums `CheckTemplateKind`, `CheckResultType`, `CheckResult`, `VehicleBodyType`), `helpers/vehicle-check-template.rules.ts`.

## 4. API Endpoints & RBAC
Resource `garage_vehicle_check_templates`; audit module `GARAGE_VEHICLE_RECEPTION`. Đọc dùng quyền `read` (lập phiếu); mọi thao tác ghi dùng quyền `update`.

| Method | Route | Quyền | Mô tả |
|---|---|---|---|
| GET | `/api/v2/vehicle-check-templates-garage` | read | Cây khối → hạng mục và các góc chụp (lọc theo query) |
| PATCH | `…/reorder` | update | Gán lại `sort_order` theo thứ tự `ids`; mọi id phải cùng loại và cùng khối cha |
| POST | `…` | update | Thêm khối, hạng mục hoặc góc (thêm cuối nhóm cùng cấp) |
| PATCH | `…/:id` | update | Sửa tên, bật/tắt, cờ bắt buộc… |
| DELETE | `…/:id` | update | Xóa mềm |

`reorder` khai báo trước `:id`.

## 5. Logic Nghiệp vụ Trọng tâm
- `findActiveTree(bodyType, manager?)`: cấu hình đang bật cho một kiểu xe, đọc trong transaction của người gọi (module phiếu dùng).
- Xóa: dòng hệ thống (`is_system`) trả `409`, chỉ cho tắt; khối còn hạng mục trả `409`.
- Tạo ITEM yêu cầu khối cha tồn tại (400 nếu không).
- Migration quyền `20261203160200` chỉ cấp `read` cho resource này (sao chép theo role đang có quyền `garage`); quyền `update` không cấp sẵn, admin gán có chủ đích cho quản lý xưởng, role `*` vẫn làm được.

## 6. Tích hợp Liên Module
- Xuất `VehicleCheckTemplatesGarageModule` → `VehicleCheckTemplatesGarageService` cho `vehicle-receptions-garage`.
- `rbac-core`: resource đăng ký trong `erp-resource.enum.ts` và `available-resources.data.ts`.
- Đăng ký: `src/app.module.ts`, `src/db/data-source.ts`.

## 7. Quy tắc Kiểm thử
- Spec: service, controller, `vehicle-check-template.rules.spec.ts`; migration seed có spec riêng.
- Lệnh: `bunx jest --forceExit src/v2/modules/vehicle-check-templates-garage src/migrations/20261203160`, `bun run type:check`.
- Đổi seed hoặc cấu trúc cây: đối chiếu DB thật (skill `erp-gate-0-precheck`) và kiểm tra phiếu đang mở không bị ảnh hưởng (snapshot).
