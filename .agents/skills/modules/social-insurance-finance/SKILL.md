---
name: social-insurance-finance
description: Module tri thức Bảo hiểm xã hội V2 trong erp-api (src/v2/modules/social-insurance-finance, API /api/v2/social-insurance-finance) gồm bảng đóng BHXH theo tháng lấy từ bảng lương, danh sách tăng giảm, mã số BHXH, nạp và đối soát C12. Đọc trước khi sửa bảng đóng BHXH hoặc đối soát C12.
---

# Bảo hiểm xã hội - Backend (`erp-api`)

Chốt 2027-01-02, KINDU-7176. Số đóng lấy từ `PayrollSheetService` (skill `payroll-finance`), module này không tự tính bảo hiểm.

## 1. Bảng
- `social_insurance_codes_finance`: mã số 10 chữ số, mỗi người một mã, mã không trùng.
- `social_insurance_statements_finance`: C12 của một chi nhánh một tháng (`rows`, `notes` jsonb). Nạp lại thì thay dòng, giữ ghi chú. Gỡ thì ghi `extra_data.removedAt`; mọi câu đọc và ghi chú phải coi bản đó là chưa nạp.

## 2. API `/api/v2/social-insurance-finance`
- `overview`, `sheet`, `sheet/export`, `c12/template`: `social_insurance:read`.
- `POST c12/import?dryRun=`, `DELETE c12`, `PUT notes`, `PUT codes`: `update`. Quyền này không có `approve`.
- Lọc chi nhánh bằng `@BranchScoped`. Nhật ký không ghi mức đóng và mã số.

## 3. Quy tắc
- Phần công ty không gồm kinh phí công đoàn vì không nộp cho cơ quan BHXH.
- Tăng giảm so với tháng trước; tháng 01/2027 trả `changes: null`.
- Nối dòng C12 với nhân viên theo mã số, rồi CCCD, rồi họ tên khi chỉ có một người trùng tên.
- Kết quả: `MATCH`, `MISSING` (C12 thiếu), `EXTRA` (C12 thừa), `BASE_DIFF`, `AMOUNT_DIFF`. Lệch tới 10đ coi là làm tròn.
- Nạp C12 thì lưu mã số cho người đã nối mà chưa có mã; không đè mã cũ.

## 4. Smoke
Chung `bun run test:smoke:payroll-branch-scope`.
