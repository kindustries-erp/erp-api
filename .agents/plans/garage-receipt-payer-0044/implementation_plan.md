# Sửa bên thanh toán GR-PDV2610-0044 và cách phân bổ thu KH/BH (erp-api)

Track: T1 | Structure: N/A (sửa một helper và một script) | Branch: `erp-master` | DB: `erp_greenway_production` | Consistency Check: đạt
Plane: Story KINDU-3783, Task KINDU-3784..3788. Tiền lệ: Story KINDU-3511, Task KINDU-3516 (plan `garage-debts-cleanup`), chưa kiểm trạng thái hiện tại.

## Context

Danh sách công nợ T10 báo khách 0044 còn nợ 3.648.700, số đúng là 148.700. Phiếu thu `PT-GARA-261020-381` (3.500.000) đang ghi bên trả BH.

Nguyên nhân gốc: ngày 07/12 script `fix-garage-receipt-payer.ts` đổi phiếu này từ KH sang BH, có lẽ vì nội dung sao kê "thanh toan xe bao hiem 50E95703". Việc đổi đó sai: người chuyển là PHẠM VĂN TÂN, còn Bảo Long đã trả đúng và đủ phần của mình 1.648.700.

## Kết quả rà (chỉ đọc, 215 phiếu đã kết thúc từ 07/2026)

| Nhóm | Phiếu | Xử lý trong plan |
|---|---|---|
| Đúng lỗi này (thu BH vượt phần BH, khách hiện sai) | chỉ `GR-PDV2610-0044` | Có |
| Lệch kiểu khác: danh sách tháng bỏ sót "hoa hồng chung chưa phân bên" | `GR-PDV2608-0026` (hiện 500.000, sổ 1.996.880), `GR-PDV2608-0006` (hiện 0, sổ 298.640) | Không, chờ anh quyết |
| Thu gắn dòng sao kê "Chuyen von noi bo" | `GR-PDV2607-0061` (10.604.790), `GR-PDV2607-0014` (2.660.850) | Không, kế toán xem |

Các phiếu BH khác có người chuyển không mang tên bảo hiểm (tài khoản chuyển theo lô) đều không làm lệch công nợ.

## Spec

- AC-1: 0044 hiện khách đã thu 3.500.000, còn 148.700; bảo hiểm đã thu 1.648.700, còn 0.
- AC-2: khoản thu ghi BH vượt phần BH phải thu được chuyển phần dư sang khách (sai số 1.000).
- AC-3: chạy lại script cũ không đổi 0044 về BH.

Ngoài phạm vi: hai nhóm "Không" ở bảng trên, đổi UI, đổi schema.

## Thiết kế

```mermaid
graph LR
  R[Khoản thu] --> A[allocateReceiptsToPayers] --> C{BH > phải thu BH?}
  C -- có --> K[chuyển phần dư sang KH, tối đa bằng phần KH]
  C -- không --> G[giữ nguyên]
```

Giữ nguyên chữ ký hàm và tổng `kh + bh`. Nơi gọi duy nhất: `garage-monthly-receivables-breakdown.service.ts`.

## Task

- [ ] ~~**2.1.1 Phân bổ phần BH dư sang KH** (P0, AC-2)
  - `src/kgara-api-core/helpers/kgara-receipt-payer-allocation.helper.ts` và `.spec.ts`
  - DoD: case 3.500.000 BH + 1.648.700 BH, dueKH 3.648.700, dueBH 1.648.700 cho `kh=3.500.000, bh=1.648.700`; test cũ vẫn qua.
  - Verify: `bunx jest src/kgara-api-core/helpers/kgara-receipt-payer-allocation.helper.spec.ts`
- [x] **2.1.2 Bỏ dòng 0044 khỏi `FIXES`** (P1, AC-3)
  - `src/v2/modules/debts-flow-garage/scripts/fix-garage-receipt-payer.ts`
  - Verify: `bunx tsc --noEmit`
- [x] **3.1.1 Sửa dữ liệu 0044** (P0, AC-1), cần anh duyệt riêng trước khi ghi
  - Anh sửa trên giao diện: phiếu `PT-GARA-261020-381` → Bên thanh toán = Khách hàng, nội dung "1. KH thanh toán".
  - Lần đổi trước từng sinh phân bổ trùng (phải chạy `repair-0044-dup-allocation.js`). Sau khi sửa em đọc DB kiểm: dòng CUSTOMER thu 3.500.000 còn 148.700, dòng INSURER thu 1.648.700, không có phân bổ trùng.
  - Nếu sai: đổi lại BH trên giao diện và báo anh trước khi làm gì thêm.
- [x] **3.1.2 Cập nhật Module Skill `debts-flow-garage`** với quy tắc: bên trả theo người chuyển tiền, không theo chữ "bảo hiểm" trong nội dung sao kê.
- [ ] **3.1.3 Commit, push `erp-master`, chờ CI xanh.** Đồng bộ xuống nhánh Greenway là bước riêng, hỏi anh trước.

## Rollback

Code: revert commit. Dữ liệu: đổi lại bên trả trên giao diện.

## Session Checkpoint
- 2026-12-08, user đổi hướng: không đổi logic phân bổ (đã gỡ 2.1.1, AC-2 hủy). Sửa dữ liệu 0044 bằng SQL (`backups/garage-debts-cleanup/fix-payer-0044-sql.js`), AC-1 đạt.
- Tiếp theo: quét DB tìm phiếu ghi nhầm bên trả và sửa (user đã yêu cầu).
- Đã quét 386 khoản thu và sửa 7 khoản bảo hiểm chuyển mà ghi KH (sao kê đứng tên công ty bảo hiểm), số còn nợ không đổi. Hoàn tác: `backups/garage-debts-cleanup/revert-payer-insurer-*.json`.
- Còn mở, chờ kế toán: nghi thu trùng ở GR-PDV2608-0043/0044/0045 và GR-PDV2610-0017 (phiếu PT không sao kê cùng số tiền với khoản có sao kê); GR-PDV2607-0022-Copy1 không có bằng chứng bên trả.
