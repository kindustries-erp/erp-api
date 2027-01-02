---
name: attendance-management
description: Module tri thức Chấm công V2 trong erp-api (src/v2/modules/attendance-management, API /api/v2/attendance-management, engine src/v2/core/engines/payroll) gồm bảng công theo chi nhánh và tháng, ký hiệu công, tăng ca, nạp Excel, công chuẩn, chốt và bỏ chốt. Đọc trước khi sửa chấm công hoặc làm phần tính lương dựa trên bảng công.
---

# Chấm công - Backend (`erp-api`)

Chốt 2027-01-01, KINDU-7174. Áp dụng từ tháng 01/2027. Là đầu vào của tính lương (đợt 2, KINDU-7175).

## 1. Bảng
- `attendance_sheets_management`: unique (chi nhánh, kỳ), `standard_days`, `DRAFT`/`LOCKED`, người chốt và bỏ chốt.
- `attendance_entries_management`: unique (nhân viên, ngày) trên toàn công ty, nên một ngày chỉ chấm ở một chi nhánh.
- Migration `20270101100000-create-attendance-management.ts`; `down()` từ chối khi còn ô công.

## 2. API `/api/v2/attendance-management`
`overview`, `grid`, `template` (quyền `attendance:read`); `cells`, `standard-days`, `import?dryRun=` (`update`); `lock`, `sheets/:id/reopen` (`approve`). Lọc chi nhánh bằng `@BranchScoped` (bản ghi và `branchId`).

## 3. Quy tắc
- Ký hiệu: `X` 1 công, `N` 0,5, `P` phép 1, `L` lễ 1, `K` không lương, `CN` nghỉ tuần. Kèm giờ tăng ca: `X+2`, `+8`, `L+4`.
- Loại tăng ca suy từ ngày: ô `L` là ngày lễ, `CN` hoặc Chủ nhật là ngày nghỉ, còn lại là ngày thường. Tính ở `core/engines/payroll`, không lưu.
- Công chuẩn mặc định là số ngày Thứ 2 đến Thứ 7 của tháng (tính cả lễ), sửa được từng tháng khi chưa chốt.
- Người thuộc nhiều chi nhánh hiện ở mọi bảng; ngày đã chấm nơi khác có `elsewhere`, ghi đè thì 409 và không ghi ô nào.
- Nạp Excel: lấy sheet đầu tiên, cột ngày nhận theo số 1 đến 31. Ô trống giữ công đang có; mã nhân viên lạ bị bỏ qua và cảnh báo; ký hiệu lạ thì chặn cả file.
- Chốt: cần có ô công, không quá tháng hiện tại, tháng trước còn ô công chưa chốt thì chặn. Bỏ chốt chỉ tháng mới nhất, bắt buộc lý do.
- Lương của tháng đã chốt (kể cả do chi nhánh khác trả) thì không bỏ chốt công được, phải bỏ chốt lương trước.

## 4. Smoke
`bun run test:smoke:attendance-branch-scope`: tài khoản tạm chỉ có quyền ở Đào Trí phải nhận 403 ở mọi route đọc, ghi, nạp, chốt của chi nhánh khác. Không chạy trên production.
