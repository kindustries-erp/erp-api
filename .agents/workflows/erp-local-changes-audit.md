---
description: Kiểm tra thay đổi local của erp-api có tuân thủ erp-api-structure không. Nếu chưa đạt thì lập plan enhance và fix theo /erp-plan và dừng chờ OK; riêng khi chạy trước commit/push thì sửa luôn lỗi trong diff.
---

# 🛡️ `/erp-local-changes-audit` — erp-api

Workflow này đối chiếu thay đổi local (chưa commit) của `erp/erp-api` với chuẩn cấu trúc trong `erp-api-structure`. Nếu chưa đạt thì **lập plan** enhance và fix, trình trong hội thoại, rồi **dừng chờ `OK`**. Không tự sửa code, trừ khi chạy ở "Chế độ trước commit" bên dưới.

Kỹ năng chi tiết nằm ở skill `erp-local-changes-audit`. Nạp `erp-api-structure` và `erp-api-truth` trước.

## Quy trình

1. **Thu thập thay đổi** (chỉ đọc, trong `erp/erp-api`): `git status --short`, `git diff --stat`, rồi đọc từng file đổi.
2. **Quét kích thước và Clean DI**:
   ```bash
   bun .agents/skills/erp-api-structure/scripts/scan-oversized-files.ts --strict
   ```
   Chỉ lấy kết quả liên quan đến file đổi. Danh sách tồn đọng cả repo chỉ để tham khảo.
3. **Đối chiếu từng rule** trong bảng dưới. Mỗi dòng ghi PASS hoặc FAIL kèm `file#dòng`.
4. **Xuất báo cáo** theo bố cục tuân thủ: `1. Tổng quan`, `2. Bảng tuân thủ`, `3. Kết luận`. Dòng bắt buộc: `Plane: KINDU-xx` hoặc `Plane: không theo dõi`.
5. **Nếu có FAIL**: quét Plane tìm tiền lệ (skill `plane-work-items`, mục Quét tiền lệ), rồi lập plan enhance và fix theo mẫu `/erp-plan` (Task 3 cấp, DoD, Verification). Plan phải có bước tạo hoặc cập nhật Plane (Module, Cycle, Story, Task con) **trước** mọi sửa file. Trình trong hội thoại, đặt `RequestFeedback: true`, rồi **DỪNG** chờ `OK`.

## Chế độ trước commit

Áp dụng khi `/erp-git-workflow` gọi, hoặc người dùng bảo audit kèm sửa ("fix nếu có"). Bước này bắt buộc trước mọi commit và push.

1. Làm đủ bước thu thập, quét và đối chiếu ở trên. Chỉ tính lỗi do diff hiện tại gây ra; lỗi có sẵn ngoài diff thì ghi vào báo cáo, không chặn commit.
2. **Sửa luôn, không chờ `OK`**: FAIL nằm trong file đang đổi và không đổi hành vi nghiệp vụ, ví dụ thiếu test, thiếu i18n, sai component chuẩn, file đang đổi vượt ngưỡng; và lỗi logic do chính diff này gây ra.
3. **Dừng hỏi**: phải đổi nghiệp vụ đã chốt, contract API, schema hoặc dữ liệu DB, hay sửa lan sang module ngoài diff. File V1 vượt ngưỡng dòng thì để nguyên.
4. Sửa xong thì chạy test liên quan tới file vừa sửa và audit lại phần đó. Hết FAIL mới commit.
5. Báo ngắn gọn: đã kiểm gì, FAIL nào, đã sửa ra sao, còn gì để lại.

Ở chế độ này không cần lập plan riêng hay tạo task Plane cho lỗi nhỏ; ghi vào task đang làm.

## Bảng rule kiểm

| Rule | Ngưỡng hoặc tiêu chí | Nguồn |
| :--- | :--- | :--- |
| Controller không vượt ngưỡng | > 300 dòng là cảnh báo, >= 1000 là nghiêm trọng | `erp-api-structure` mục 1 |
| Service không vượt ngưỡng | > 500 dòng là cảnh báo | `erp-api-structure` mục 1 |
| Helper, engine không vượt ngưỡng | > 800 dòng là cảnh báo | `erp-api-structure` mục 1 |
| Clean DI, không overload và không union type trong constructor | Bắt buộc | `erp-api-structure` mục "Clean Constructor" |
| Facade giữ nguyên contract | Không đổi route, query, status, DTO response | `erp-api-structure` mục 2 |
| Controller không trả Entity | Chỉ trả DTO đã map | `erp-api-structure` mục 4 |
| Spec co-located | Logic mới có `.spec.ts` cạnh file | `erp-api-structure` mục 4 |
| Route v2 | `api/v2/<module>`, không alias v1 | `erp-api-structure` Phần B |
| Response list v2 | `{ items, pagination, summaries?, extraData? }` | `erp-api-structure` Phần B |
| Field link FK dùng bộ chung | Field FK nội bộ sửa cục bộ dùng `link-override-core` (`LinkSourcePort` + `BaseLinkOverrideEngine`), không tự lặp `source_snapshot`/`overrides`; link-source chỉ đọc; FK không tồn tại trả 404; chỉ Nhóm A (không khóa cha-con, không FK hệ thống) | `erp-api-structure` Phần B, `v2-module.md` mục 5d |
| Script độc lập | Không đường dẫn tuyệt đối, dry-run mặc định | `erp-api-structure` mục "Script độc lập" |
| Plane trước khi làm | Khi plan fix có FAIL: có bước tạo/cập nhật Module, Cycle, Story, Task con (tên `[module] X.Y.Z`, có start/target date, state Backlog→Todo) trước mọi sửa file. Báo cáo ghi `Plane: KINDU-xx` | `plane-work-items` (mục Luồng state, Quy ước tên, Lịch Cycle, Quét tiền lệ) |

## Quy tắc

- Các lệnh cấm dưới đây áp dụng cho phần kiểm. Ở "Chế độ trước commit", sau khi sửa thì được chạy test liên quan.
- Không chạy `bun run build`, test runner hay `migration:run` trong audit.
- Nếu cần đọc DB để xác nhận schema, chạy `SELECT current_database();` trước và báo tên DB.
- Không in giá trị từ `.env`.
- Chỉ kết luận từ mã đã đọc. Nếu chưa kiểm, ghi "chưa kiểm".
