# Walkthrough: Import sao kê V2 (kiểm tra trước, file mẫu, lịch sử, đối soát)

Ngày 2026-12-18. DB `erp_demo`.

## Đã làm
- **DB**: bảng `finance_import_batches`, backfill 59 lô cũ (BANK 58 lô/1.987 dòng, CASH 1 lô/177 dòng).
- **API**: kiểm tra trước (không ghi), file mẫu cho mọi tài khoản, lịch sử lô, lưu và tải file gốc, `skipKeys` khi import, `lastUploadDate`/`lastStatementDate` theo lô.
- **Web**: drawer import hai tab (Import, Lịch sử), xem tệp, bảng kết quả kiểm tra, cảnh báo số dư, hoàn tác lô cũ.

## Lỗi đã sửa (có test tái hiện)
- Hai tệp chồng ngày trong cùng một lần import ghi dòng chung hai lần.
- Hai dòng chung số tham chiếu có thể ghi đè nhau.
- Nhập tay rồi import cùng giao dịch bị cộng hai lần: nay báo "Nghi trùng", mặc định bỏ qua.
- Parser TCB gán ngày hiện tại khi không đọc được ngày; parser sổ quỹ nhận "Số tham chiếu" là cột Chi.
- Giao diện nhận `.xls` trong khi API từ chối.

## Kiểm chứng
- erp-api: jest 49 suites, 281/281; `tsc` và eslint sạch; smoke 73/73.
- erp-web: vitest 42 files, 165/165; `tsc`, eslint, prettier sạch; E2E `cashflow-management-write-v2` 20/20, gồm mobile 390×844.
- Phát lại 2.183 dòng thật qua planner: 100% nhận ra là trùng, không khớp nhầm.

## Chưa kiểm
- File gốc thật của TCB/BIDV: bucket demo không còn 9 file sao kê cũ. Parser mới chỉ chạy với file dựng trong test.

## Triển khai
- Chạy migration `20261218150000` và đưa API lên trước Web. Client cũ vẫn import được vì `skipKeys` là tùy chọn.
- Rollback: hoàn tác code và chạy `down()` (chỉ xóa `finance_import_batches`).
