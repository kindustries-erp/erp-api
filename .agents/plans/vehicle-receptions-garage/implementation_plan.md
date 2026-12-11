# Phiếu tiếp nhận và bàn giao xe garage: Kế hoạch triển khai (erp-api + erp-web)

Số hóa mẫu Excel "Phiếu tiếp nhận và bàn giao xe" (sheet 4 cửa / 5 cửa / MiniVan): checklist tình trạng lúc nhận và lúc giao, ảnh chụp theo góc, Setting cấu hình khối/hạng mục/góc chụp, xuất PDF để in và ký tay.

Track: N/A (module mới, v2)
Structure: /erp-api-structure (Phần B, module v2) + /erp-ui-structure (+ /standardize-table, /standardize-drawer)
Consistency Check: đạt
Plane: không theo dõi (user chốt 2026-12-03)

## 🔎 Tiền lệ trên Plane
- Không quét (Plane không theo dõi cho task này).

## 📝 Spec
- **Mục tiêu**: Tư vấn dịch vụ lập phiếu tiếp nhận xe (checklist + ảnh), kiểm lại lúc giao; khối/hạng mục/góc chụp cấu hình được.
- **Phạm vi**: 4 bảng + seed; API template (cây) và phiếu (CRUD, workflow, checks, ảnh); Web danh sách + drawer + Setting + chụp ảnh nén + xuất PDF/In.
- **Ngoài phạm vi**: ký trên tablet, sơ đồ chấm vết, tạo RO từ phiếu, ghi ngược ngày sang `cases_garage`, báo cáo thống kê NG.

### Quyết định đã chốt
1. Phiếu tạo độc lập, `case_id` nullable, gắn RO có sẵn sau (Số RO = `cases_garage.case_code`).
2. Ký tay trên bản in; UI có Xuất PDF và In.
3. Ảnh bắt buộc theo Setting: `kind = PHOTO_ANGLE` + `is_required` (mặc định không bắt buộc).
4. Không dùng `branch_id` (mỗi bản triển khai một xưởng).

### Tiêu chí chấp nhận
- AC-1: Setting thêm/sửa/ẩn/sắp xếp/xóa mềm khối, hạng mục, góc chụp; dòng hệ thống không xóa được.
- AC-2: Tạo phiếu sinh checklist lần nhận theo cấu hình đang bật đúng kiểu xe, lưu lại tên khối/hạng mục.
- AC-3: Đổi Setting không làm đổi phiếu cũ.
- AC-4: `DRAFT → RECEIVED → DELIVERED`; hủy từ DRAFT/RECEIVED; chuyển sai trả 409.
- AC-5: Nhận xe bị chặn khi thiếu ảnh của góc `is_required` hoặc hạng mục NG có `require_photo_when_ng`.
- AC-6: Ảnh theo stage/angle, gắn hạng mục; xóa mềm có người xóa; file qua owner `GARAGE_VEHICLE_RECEPTION`.
- AC-7: Checklist lần giao chỉ sửa khi `RECEIVED`.
- AC-8: RBAC từng endpoint; ảnh kiểm thuộc phiếu (chặn IDOR).
- AC-9: Web chụp ảnh camera, nén JPEG ≤1600px trước upload.
- AC-10: Xuất PDF/In đủ khối như mẫu Excel kèm ảnh thu nhỏ.

| AC | Task | Verification |
| :--- | :--- | :--- |
| AC-1 | 2.2.1, 2.3.1, 3.3.1, 3.3.2 | template service spec, controller spec, test Setting |
| AC-2, AC-3 | 1.2.2, 2.2.2 | command service spec |
| AC-4, AC-7 | 2.2.3 | workflow service spec |
| AC-5, AC-6 | 2.2.4, 2.3.3 | photo service spec, controller spec |
| AC-8 | 1.2.3, 2.3.x | controller spec |
| AC-9 | 3.1.2, 3.2.4 | vitest compressImage, panel ảnh |
| AC-10 | 3.4.1 | vitest template in |

## 🏛️ Thiết kế kỹ thuật

### Bảng
1. `vehicle_check_templates_garage` (cây): `kind` SECTION/ITEM/PHOTO_ANGLE, `parent_id`, `code`, `name`, `result_type`, `allow_other_note`, `body_types`, `icon`, `default_result`, `require_photo_when_ng`, `is_required`, `sort_order`, `is_active`, `is_system`, xóa mềm, audit.
2. `vehicle_receptions_garage`: header (mã TN, case_id, status, body_type, khách hàng, xe, km, fuel 0–4, yêu cầu, lưu ý, section_notes, test_drive_consent, nhận/giao, cancelled_reason).
3. `vehicle_reception_checks_garage`: kết quả theo stage, lưu lại tên khối/hạng mục.
4. `vehicle_reception_photos_garage`: ảnh theo stage/angle (+ angle_name), check_id, damage_type, xóa mềm.

### Module API
- `src/v2/modules/vehicle-check-templates-garage` → `api/v2/vehicle-check-templates-garage`, resource `garage_vehicle_check_templates`.
- `src/v2/modules/vehicle-receptions-garage` → `api/v2/vehicle-receptions-garage`, resource `garage_vehicle_receptions`.

### Web
- `src/v2/modules/garage-vehicle-receptions` (mẫu `operating-expenses-garage`).
- `src/v2/modules/garage-vehicle-check-settings`.

## 📋 Task Breakdown 3 Cấp & DoD

### Phase 1: Database (erp-api)
- [x] 1.1.1 Entity template (cây) + enums
- [x] 1.1.2 Entity phiếu + enums
- [x] 1.1.3 Entity checks, photos
- [x] 1.1.4 FileOwnerType/FileCategory, ErpResource, đăng ký data-source
- [x] 1.2.1 Migration tạo 4 bảng (+ spec)
- [x] 1.2.2 Migration seed khối/hạng mục/góc chụp (+ spec)
- [x] 1.2.3 Migration seed quyền (+ spec)

### Phase 2: API (erp-api)
- [x] 2.1.1 DTO template
- [x] 2.1.2 DTO phiếu
- [x] 2.2.1 Service template (+ spec)
- [x] 2.2.2 Command service phiếu (+ spec)
- [x] 2.2.3 Workflow service (+ spec)
- [x] 2.2.4 Photo service + file owner policy (+ spec)
- [x] 2.2.5 Query service, mapper, facade (+ spec)
- [x] 2.3.1 Controller + module template, app.module
- [x] 2.3.2 Controller phiếu (+ spec)
- [x] 2.3.3 Controller ảnh + module phiếu (+ spec)

### Phase 3: UI (erp-web) (xong trong commit erp-web `001a2626`)
- [x] 3.1.1 RBAC enum, DTO, API client
- [x] 3.1.2 compressImage + V2FileUpload capture
- [x] 3.1.3 Queries/mutations
- [x] 3.2.1 Trang danh sách + route/menu
- [x] 3.2.2 Drawer tab Thông tin
- [x] 3.2.3 Organism checklist
- [x] 3.2.4 Panel ảnh theo góc
- [x] 3.2.5 Hành động Nhận/Giao/Hủy/Xóa
- [x] 3.3.1 Setting khối/hạng mục
- [x] 3.3.2 Setting góc chụp
- [x] 3.4.1 Xuất PDF / In
- [x] 3.5.1 Locale VI/EN

### Phase 4: QC & Knowledge Sync
- [ ] 4.1.1 Smoke API (chưa có bằng chứng)
- [x] 4.1.2 E2E web: `e2e:vehicle-receptions-garage` 20/20 PASS trên staging theo commit `001a2626`, chưa chạy lại sau khi thêm khách garage
- [x] 4.1.3 Final gate: code đã ở `erp-master`, staging và production (2026-12-05)
- [x] 4.2.1 Module skill (`e106f741` và skill web)

## ⏸️ Session Checkpoint
- **Active Task**: không còn task đang làm (đối chiếu git ngày 2026-12-05)
- **Tiến độ chi tiết**: Phase 1–2: 15 suite / 72 test jest pass lúc 2026-12-03; migration 20261203160000/160100/160200 đã chạy trên erp_greenway_staging. Phase 3 đã commit.
- **Hành động tiếp theo khi Resume**: chạy lại E2E tiếp nhận xe.

## Việc làm sau (đã chốt 2026-12-04)

- [x] (đã làm ở `518ea7f2` / `c9f07c8d`, plan web `garage-customer-profiles`) Bảng khách hàng garage riêng. Ô SĐT ở phiếu tiếp nhận thành ô tìm kiếm (gõ SĐT ra gợi ý); chọn gợi ý thì điền tên, SĐT và mã KH (ngầm, không có ô nhập). SĐT chưa tồn tại thì tạo khách hàng mới khi lưu phiếu.
  - Hiện trạng DB staging (kiểm 2026-12-04): `erp_business_partners` 115 khách, 0 SĐT; `cases_garage.source_snapshot.customerPhone` rỗng cả 779 phiếu.
  - UI đã sẵn: form đưa Khách hàng, SĐT, Biển số lên đầu; ô Mã KH đã bỏ, `customerCode` vẫn nằm trong form và payload. Dùng `V2AutocompleteInput` (gõ tự do + gợi ý từ server).
