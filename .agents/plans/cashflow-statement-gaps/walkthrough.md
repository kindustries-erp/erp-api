# Walkthrough: Dò khoảng thiếu sao kê, lịch sử import dạng bảng, nút Tạo giao dịch

Ngày 2026-12-18. DB `erp_demo`. Không có migration. Plane: không theo dõi, tạo bù sau, liên kết KINDU-4283.

## Đã làm
- **API**: `GET import/gaps`, thêm `gapsAfter` vào `import/preview`. Quy tắc dò nằm ở `import/statement-gaps.ts`.
- **Web**: cảnh báo khoảng thiếu dưới ô tài khoản và trong kết quả Kiểm tra; lịch sử import là bảng có phân trang; "Tạo giao dịch" là nút chính.

## Lỗi sửa thêm sau khi audit
- API: diễn giải dài lặp lại làm treo tiến trình (khóa mất hậu tố); số phiếu dùng lại ghi đè dòng năm cũ; số dư cuối sai khi file chỉ có ngày; `skipKeys` vượt 1 MB bị từ chối; ô số dư trống của TCB CSV bị đọc thành 0; thông báo sai khi hoàn tác lô chỉ cập nhật; giao dịch ghi sổ khác ngày có thể báo thiếu giả.
- Web: kết quả import không cập nhật khi hoàn tác ở tab Lịch sử; ô tài khoản bị khóa sau khi import; lịch sử lệch trang khi lỗi tải; chọn lại tệp đã sửa không thay tệp cũ; Esc ở hộp xác nhận đóng luôn drawer; ô ngày Excel hiện thành số khi xem tệp; chọn ghi dòng nghi trùng mà vẫn chỉ thấy cảnh báo thiếu; cú bấm đầu tiên vào tên tệp bị mất.

## Kiểm chứng
- erp-api: jest module và file đính kèm 50 suites, 293/293; `tsc`, eslint sạch; smoke 81/81.
- erp-web: vitest module và component dùng chung 341 files, 1.820/1.820; `tsc`, eslint, prettier sạch; E2E `cashflow-management-write-v2` 25/25, gồm mobile 390×844.
- Xóa giả lập khoảng 24.000 đoạn trên dữ liệu thật của 3 tài khoản NH: không báo giả khi đủ, không bỏ sót đoạn nào có thu khác chi, không sai số tiền. 13 lượt tách một đoạn thành hai khoảng liền nhau, tổng vẫn đúng.

## Giới hạn
- Không dò được đoạn thiếu có tổng thu bằng tổng chi, và đoạn sau giao dịch mới nhất.
- Sổ quỹ chưa dò được vì 177 dòng đã import không có số dư.
- Cảnh báo chỉ nằm trong drawer import, trang danh sách không hiện.
- Chưa thử file TCB/BIDV gốc.
- File sao kê gốc nằm trong kho tệp chung: ai có quyền `ATTACHMENTS` READ đều xem được. Trên `erp_demo`, mọi vai trò có quyền này đều đã có quyền đọc sao kê.

## Triển khai
- API lên trước Web. Hoàn tác code là đủ để rollback phần này.
