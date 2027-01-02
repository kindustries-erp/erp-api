---
name: payroll-finance
description: Module tri thức Tính lương V2 trong erp-api (src/v2/modules/payroll-finance, API /api/v2/payroll-finance, engine src/v2/core/engines/payroll và core/engines/allocation) gồm hồ sơ lương theo tháng hiệu lực, mức pháp định có duyệt, khoản phát sinh, BHXH, thuế TNCN, chia chi phí chi nhánh, chốt và bỏ chốt, phiếu lương nhân viên (API /api/v2/my-payslips), đối soát tiền chi lương. Đọc trước khi sửa tính lương, mức bảo hiểm hoặc thuế.
---

# Tính lương - Backend (`erp-api`)

Chốt 2027-01-02, KINDU-7175, KINDU-7176, KINDU-7177. Áp dụng từ tháng 01/2027. Đầu vào là bảng công (skill `attendance-management`).

## 1. Bảng
- `payroll_profiles_finance`: hồ sơ lương theo ngày đầu tháng hiệu lực; bản mới nhất không sau tháng tính lương là bản áp dụng.
- `payroll_statutory_settings_finance`: tỷ lệ bảo hiểm, trần sàn, thuế, tăng ca theo tháng (jsonb `rules`). Migration nạp mức 01/2027 và 02/2027 ở trạng thái chưa duyệt.
- `payroll_items_finance`: unique (nhân viên, tháng, loại).
- `payroll_runs_finance`, `payroll_run_lines_finance`: chỉ có khi đã chốt, lưu nguyên đầu vào và kết quả. Unique (nhân viên, tháng) nên một người chỉ ở một bảng lương.
- `payroll_slips_finance`: phiếu đã gửi, unique (nhân viên, tháng), chụp lại dòng lương lúc gửi.
- `payroll_payments_finance`: phiếu chi (sao kê, sổ quỹ) ↔ dòng lương đã chốt, nhiều với nhiều.

## 2. API `/api/v2/payroll-finance`
- `overview`, `sheet`, `sheet/export`, `profiles`, `profiles/history`, `*/template`, `settings`: `payroll:read`.
- `GET summary?from=&to=&groupBy=BRANCH|MONTH|DEPARTMENT`: `read`, chỉ kỳ đã chốt. `employerCost` theo chi nhánh trả, `costBorne` theo chi nhánh chịu sau khi chia; gộp phòng ban của một chi nhánh thì `costBorne` là `null` để không lộ lương người do nơi khác trả.
- `PUT items`, `PUT/DELETE profiles`, `profiles|items/import?dryRun=`, `PUT settings`: `update`.
- `POST runs` (chốt), `runs/:id/reopen`, `settings/:id/approve`: `approve`.
- `GET slips`, `GET payments`: `read`. `POST slips/send`, `slips/paper`, `payments`, `DELETE payments/:id`: `update`.
- `GET /api/v2/my-payslips`, `POST my-payslips/:id/answer`: chỉ cần đăng nhập, luôn lọc theo `users_management.employee_id` của người gọi; không trả chi phí công ty.
- Lọc chi nhánh bằng `@BranchScoped`. Sửa và duyệt `settings` không gắn `@BranchScoped` nên tài khoản giới hạn chi nhánh bị từ chối.
- `@AuditLog` dùng `bodyKeys`: nhật ký ghi người, chi nhánh, tháng, không ghi số tiền. Route mới có số lương phải giữ cách này.

## 3. Quy tắc tính
- Bản nháp không lưu: `sheet` tính lúc xem (`helpers/payroll-sheet.builder.ts`). Chốt mới ghi snapshot, sau đó đổi hồ sơ hay mức không làm đổi tháng đó.
- Ngày công cộng ở mọi chi nhánh, chi nhánh trong hồ sơ trả một lần, chi phí chia theo `cost_splits` (trống là 100% nơi trả). Phần lẻ dồn sao cho tổng khớp.
- Lương theo công không vượt công chuẩn (cảnh báo `WORK_OVER_STANDARD`). Phạt, tạm ứng, trừ khác trừ sau thuế.
- Không lương từ `unpaidDaysNoInsurance` ngày thì tháng đó không đóng bảo hiểm.
- Người do chi nhánh khác trả: chỉ trả về `paidBy`, không kèm số tiền.

## 4. Chốt và bỏ chốt
- Chốt bị chặn khi: bảng công chưa chốt (cả chi nhánh khác có người làm thêm), mức pháp định chưa duyệt, thực lĩnh âm, còn phiếu lương đang khiếu nại, bảng trống, bỏ cách tháng, tháng tương lai.
- Đã chốt thì không sửa hồ sơ và khoản phát sinh từ tháng đó trở về trước, không bỏ chốt bảng công liên quan.
- Bỏ chốt: chỉ tháng mới nhất, bắt buộc lý do, chưa khớp tiền chi, bút toán chưa duyệt.
- Chốt và bỏ chốt phát `DOCUMENT_CHANGED` scope `STOCK` sau commit: chốt sinh bút toán `PAYROLL_RUN` chờ duyệt, bỏ chốt gỡ. Xem skill `posting-flow-finance`. `sheet.journal` trả bút toán còn hiệu lực.
- Khóa advisory theo thứ tự `payroll:<chi nhánh>` rồi `attendance:<chi nhánh>`; giữ thứ tự này để không khóa chéo.

## 5. Nạp Excel
Ô trống giữ số đang có. Hồ sơ: mức đóng 0 là không tham gia bảo hiểm; người mới `OFFICIAL` mặc định đóng theo lương và thuế lũy tiến, còn lại khấu trừ thẳng. Khoản phát sinh: 0 là xóa.

## 6. Phiếu lương và đối soát chi
- `stale` so điều khoản, công, khoản phát sinh, kết quả với phiếu đã gửi. Gửi hàng loạt bỏ qua phiếu còn đúng và phiếu đang khiếu nại; gửi lại thì phải xác nhận lại.
- `helpers/payment-match.engine.ts` chỉ gợi ý (đủ trả mọi người, khớp tên, khớp số tiền), không tự lưu. Chỉ lấy sao kê và sổ quỹ kế toán, không lấy phiếu chi garage.

## 7. Smoke
`bun run test:smoke:payroll-branch-scope`: tài khoản tạm chỉ có quyền ở Đào Trí phải nhận 403 ở mọi route của chi nhánh khác và khi sửa, duyệt mức pháp định; gồm cả phiếu lương, đối soát chi và `social-insurance-finance`. Không chạy trên production.
