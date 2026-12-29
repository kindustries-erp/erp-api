# Hai logo công ty: web và chứng từ (erp-api + erp-web)

Hồ sơ công ty tải được logo riêng cho web và logo riêng cho bản in, PDF, Excel.

Track: N/A (module đã là v2)
Structure: /erp-api-structure + /erp-ui-structure
Consistency Check: đạt
Demo: erp-web `e2e/.artifacts/plan-hai-logo-cong-ty/index.html`
Trang E2E: `hai-logo-cong-ty` (chốt khi xong Task 4.1.1)
Plane: KINDU-6710 (task con KINDU-6711 đến KINDU-6720)

## Tiền lệ trên Plane
- Không có việc nào về tách hai logo. Liên quan: KINDU-2378, KINDU-2420. Quyết định: tạo mới.

## Spec
- **Phạm vi**: cột `document_logo`, API đọc/ghi/tải lên, Excel báo giá, drawer Hồ sơ công ty, bản in phiếu dịch vụ, phiếu tiếp nhận, phiếu thu/chi.
- **Ngoài phạm vi**: thêm logo vào phiếu nhập/xuất kho; tên, địa chỉ, hotline cố định trên bản in phiếu dịch vụ.

| AC | Nội dung | Task |
| :--- | :--- | :--- |
| `AC-1` | Lưu, đọc `documentLogo` tách khỏi `logo` | 1.1.1, 2.1.1, 3.1.1, 3.1.2 |
| `AC-2` | Logo chứng từ chỉ nhận PNG, JPG, tối đa 5MB, kiểm cả nội dung file | 2.2.1, 3.1.1 |
| `AC-3` | Chứng từ dùng logo chứng từ, thiếu thì logo web, thiếu cả hai thì giữ cách xử lý cũ | 2.2.2, 3.2.1, 3.2.2 |
| `AC-4` | Thanh điều hướng, icon tab, logo giữa mã QR vẫn dùng logo web | 3.2.2, 4.1.1 |

## Quyết định của người dùng (2026-12-29)
- Thiếu cả hai logo: giữ logo dự phòng Greenway hiện tại.
- Phiếu nhập/xuất kho: chưa thêm logo.
- Theo dõi trên Plane: có.

## Thiết kế
- DB: `company_profile_management.document_logo text NULL`, không mirror sang `company_profile`. `down()` xóa cột.
- API: `GET`/`PATCH /api/v2/company-profile-management` thêm `documentLogo`; `POST /document-logo` cùng guard và quyền với `POST /logo`.
- Rollback: revert code rồi `down()`. Deploy API trước, Web sau.

## Task
- [x] 1.1.1 Migration và entity (KINDU-6711)
- [x] 2.1.1 DTO, mapper (KINDU-6712)
- [x] 2.2.1 Endpoint `document-logo` (KINDU-6713)
- [x] 2.2.2 Excel báo giá (KINDU-6714)
- [x] 3.1.1 Web: kiểu dữ liệu, quy tắc, API (KINDU-6715)
- [x] 3.1.2 Web: hai ô tải logo (KINDU-6716)
- [x] 3.2.1 Web: bản in phiếu dịch vụ, tiếp nhận (KINDU-6717)
- [x] 3.2.2 Web: bản in thu/chi (KINDU-6718)
- [ ] 4.1.1 E2E có hình (KINDU-6719)
- [x] 4.1.2 Module Skill (KINDU-6720)

## Phát sinh khi làm
- Đầu bản in phiếu dịch vụ được mount sẵn để logo tải xong trước lần in đầu (gộp vào 3.2.1).
- Lỗi lưu, lỗi tải logo hiện trong form thay vì thay cả form (gộp vào 3.1.2).

## Session Checkpoint
- **Active Task**: không có. Còn 4.1.1 (KINDU-6719): E2E có hình.
- **DB**: `erp_greenway_production_clone_01` đã thêm riêng cột `document_logo` bằng SQL (người dùng duyệt 2026-12-29). Chưa ghi vào bảng migration; `migration:run` sau này chạy lại an toàn nhờ `IF NOT EXISTS`. DB này còn thiếu 11 migration khác, không thuộc task.
- **Chờ**: người dùng cho phép E2E tải logo lên DB này.
