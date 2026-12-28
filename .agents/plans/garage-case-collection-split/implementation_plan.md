# Thu dư và Còn phải thu tính riêng khách, bảo hiểm (KINDU-6550)

Duyệt 2026-12-28. Structure: N/A. Track: V2. Không migration, không đụng V1.

- Còn phải thu, Thu dư của phiếu dịch vụ cộng từng khoản phải thu trong `debts_garage`.
- Chỉ dùng sổ khi tổng gốc khớp tổng phiếu và đã tất toán khớp đã thu (lệch tối đa 1 đồng); còn lại tính trên cả phiếu.
- Không tính theo người trả ghi trên phiếu thu: 3 phiếu cũ ghi nhầm bên trả sẽ ra dư giả 6.023.200 đ.

## Task
- [x] 1.1.1 KINDU-6551 công thức SQL, bộ lọc tình trạng thu
- [x] 1.1.2 KINDU-6552 luật từng dòng
- [x] 1.1.3 KINDU-6553 công nợ theo khách, đối chiếu file
- [x] 2.1.1 KINDU-6554 web
- [x] 3.1.1 KINDU-6555 QC
- [x] 3.1.2 KINDU-6556 skill, audit

## ⏸️ Session Checkpoint (2026-12-28)
Code và kiểm tra xong trên `erp_demo`, đã commit lên `erp-master`. Trước khi đưa xuống staging, production: so Thu dư, Còn phải thu
trước và sau bằng truy vấn chỉ đọc. 9 phiếu sổ lệch tổng ở demo giao kế toán xem, không sửa dữ liệu.
