# Plan: Báo cáo tài chính V2 (TT200/TT133) + bắt buộc mã chi nhánh

Track: module V2 mới (plop, `/erp-api-structure` Phần B) + trang web V2 (`/erp-ui-structure`). Chỉ V2.
Repo: `erp-api`, `erp-web` · `erp-master` · DB: `erp_demo`
RequestFeedback: true · Duyệt: OK 2026-12-22

## Quyết định
- Hai chế độ cấu hình ở hồ sơ công ty: TT200 (B01-DN/B02-DN/B03-DN), TT133 (B01-DNN/B02-DNN/B03-DNN); mặc định TT200, đổi tạm trên màn báo cáo.
- Nguồn: chỉ bút toán V2 `POSTED`; công tắc gồm cả `PENDING`.
- Mã chi nhánh `branch_no` giữ 2 chữ số, thêm bắt buộc.
- QC demo: tạo bút toán V2 chờ duyệt cho hóa đơn 12/2026, không duyệt tự động.
- Ngoài phạm vi: đối tượng trên dòng bút toán (131/331 số ròng), 335, V1.

## Task Breakdown
- [x] 1.1.1 Migration `company_profile_management.accounting_regime` (TT200|TT133, mặc định TT200)
- [x] 1.1.2 Migration `branches_management.branch_no NOT NULL` (dừng nếu còn trống)
- [x] 2.1.1 DTO chi nhánh: `branchNo` bắt buộc (+spec)
- [x] 2.1.2 Hồ sơ công ty `accountingRegime` (+spec)
- [x] 2.2.1 Module `financial-statements-finance` (plop) + `app.module`
- [x] 2.2.2 SQL + helper bảng cân đối số phát sinh (+spec tổng Nợ = tổng Có)
- [x] 2.3.1 Catalog + helper B02 TT200/TT133 (+spec)
- [x] 2.3.2 Catalog + helper B01 TT200/TT133, 421 + lợi nhuận kỳ (+spec Tài sản = Nguồn vốn)
- [x] 2.4.1 Controller + facade `trial-balance`, `b02`, `b01`
- [x] 2.4.2 B03 theo `regime` (tiêu đề B03-DN/B03-DNN)
- [x] 2.4.3 Số dư đầu kỳ bằng bút toán tay (nhãn "Số dư đầu kỳ")
- [x] 3.1.1 Web: form chi nhánh bắt buộc số chi nhánh
- [x] 3.1.2 Web: hồ sơ công ty chọn chế độ kế toán
- [x] 3.2.1 Web: API + query hooks báo cáo
- [x] 3.2.2 Web: trang Báo cáo tài chính (3 tab, bộ lọc)
- [x] 3.2.3 Web: bảng cân đối phát sinh (mở rộng TK con)
- [x] 3.2.4 Web: bảng B02, B01 + cảnh báo lệch
- [x] 4.1.1 QC demo: sync hóa đơn 12/2026, kiểm cân, đổi chế độ
- [x] 4.1.2 Type-check, test liên quan, E2E kèm ảnh (md)
- [x] 4.2.1 Module Skill + `/sync-agents`
