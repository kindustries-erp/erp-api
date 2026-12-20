# Sửa ngày giờ sao kê V2, chuẩn theo cơ chế V2, đối soát V1 và rã liên kết sao kê

Repo: `erp-api` (`erp-master`) · Track: N/A (chỉ dữ liệu V2 và một script; V1 giữ nguyên)
Structure: `/erp-api-structure` (Phần B, script trong module V2) · Consistency Check: đạt · RequestFeedback: true
DB đích: `erp_greenway_production` · Plane: tạo sau OK

## Context
V1 lưu `trans_date` lẫn hai kiểu: dòng ngân hàng nhập trước bản sửa `efc8d72d` (02/08/2026) là giờ Việt Nam, sau đó là UTC. Migration `20261210101000` coi tất cả là UTC nên V2 cộng dư 7 tiếng cho các dòng cũ. Anh muốn sửa ngày giờ, đưa dữ liệu về đúng cơ chế V2, kiểm V1 có sót sao kê không, và rã liên kết sao kê V2 để đối soát rồi gắn lại sau.

Số đo chỉ đọc trên `erp_greenway_production`, 20/12/2026:

| Hạng mục | Kết quả |
|---|---|
| V1 so với V2 | 2.437 = 2.437, không dòng nào chỉ có ở một bên; tổng thu, chi bằng nhau |
| Sai giờ 7 tiếng | 1.427 dòng ngân hàng |
| Trong đó sai ngày | 274 dòng (5 dòng sang tháng khác, gồm 1 dòng sang năm 2026); mã phiếu cũng sai theo |
| Tiền mặt | 178 dòng đúng ngày, nhưng giờ là 07:00 thay vì 00:00 giờ VN |
| Số dư cuối 3 tài khoản | Khớp số ngân hàng ghi |
| Khoảng thiếu sao kê | Không thấy ở 3 tài khoản ngân hàng. Sổ quỹ không có số dư nên không dò được |
| Liên kết vào sao kê V2 | 2.017 cấn trừ hóa đơn (14.541.604.288đ), 149 phiếu garage; 0 link hóa đơn, 0 bút toán V2 |
| Đã đúng sẵn | Số tiền, loại phiếu, chi nhánh, tên đối ứng, cặp phân loại, khóa chống trùng |

## 🔎 Tiền lệ trên Plane
| Item | State | Liên quan |
|---|---|---|
| KINDU-4823, KINDU-4825 | Done | V2 làm chủ sao kê; đã đóng băng route nhập sao kê V1 |
| KINDU-4840 | Done | `dedupe_key`; giữ nguyên quy tắc |
| KINDU-4979 | Done | Bổ sung sao kê 11–17/12 vào cả V1 và V2 |
| KINDU-4109 | Done | Script gỡ phiếu garage theo danh sách; dùng lại cách ghi file khôi phục |
| KINDU-5193 | Tạm dừng | Đối soát bằng file; dùng khi gắn lại |

Đề xuất: Story mới trong module `cashflow-vouchers`, liên kết tới KINDU-4823.

## ⚠️ Điểm cần anh biết
1. **"Rã liên kết" gồm cả hai loại:** 2.017 cấn trừ hóa đơn và 149 phiếu garage. Trong đó có 3 cấn trừ chỉ có ở V2 (hóa đơn 2206, 2240, 2265; 82.123.200đ). File khôi phục giữ danh sách đầy đủ.
2. **Cấn trừ được đảo, không xóa.** Sổ cấn trừ V2 chỉ cho đảo, nên mỗi khoản có thêm một dòng đảo và lịch sử còn nguyên.
3. **Sau khi rã:** hóa đơn và sao kê trên V2 hiện chưa cấn; sơ đồ phiếu dịch vụ mất nhánh sao kê. Phiếu garage vẫn giữ trạng thái, số tiền và công nợ.
4. **Chưa gắn lại hóa đơn ở V2 ngay được:** V2 mới có 5 hóa đơn, phải chờ chuyển hóa đơn từ V1. Phiếu garage thì gắn lại được ngay.
5. **Không chạy lại script migrate garage V1 → V2** (`v1-migration`) sau khi rã, vì nó gắn lại liên kết cũ.
6. **V1 không bị ghi.** Dữ liệu V1 vẫn lẫn hai kiểu giờ.
7. Không cần deploy. Script chạy từ máy này với file env production.

## 📝 Quy tắc sửa
**Nhận kiểu giờ của dòng ngân hàng** (đọc từ V1, theo thứ tự):
1. Nhập từ 10/08/2026 trở đi → UTC.
2. `efd_date` đúng 17:00:00 và khác `trans_date` → UTC (6 dòng cũ đã bị import đè sau bản sửa).
3. Còn lại → giờ VN. Đã kiểm 13 dòng không có `efd_date` bằng chuỗi số dư và giờ giao dịch.

| Trường V2 | Giá trị mới |
|---|---|
| `transacted_at` | Đúng thời điểm thật; tiền mặt là 00:00 giờ VN |
| `trans_date` | `vnDateOf(transacted_at)` |
| `efd_date` | Dòng giờ VN: 00:00 giờ VN của ngày ghi sổ, như parser V2. Dòng trống để trống |
| `voucher_code` | Chỉ 274 dòng đổi ngày: lấy số tiếp theo trong ngày mới, cùng quy tắc `ManagementVoucherCodeService` |
| `dedupe_key` | Tính lại bằng `statementKey`/`dedupeKeyOf`, phải ra đúng giá trị cũ |
| `finance_import_batches` | Nếu DB có bảng này thì tính lại `date_from`, `date_to` (production chưa có) |

**Ngoại lệ:** `FT26124723706097` và `FT26124787701620` giao dịch 23:58 ngày 29/04, nhưng chuỗi số dư cho thấy ngân hàng ghi sổ ngày 30/04. Đặt `efd_date` = 30/04, giữ ngày giao dịch 29/04. Đã mô phỏng: không còn khoảng hở giả.

**Không tự điền:** 916 dòng chưa phân loại và 1.394 dòng chưa có đối tác. Không dòng nào khớp chính xác tên trong danh mục, nên đoán sẽ dễ sai. Script xuất danh sách để kế toán xử lý.

**Đối soát V1:** so hai chiều theo id, từng trường và tổng tiền theo tài khoản, rồi dò khoảng thiếu bằng `findStatementGaps`. Nếu lúc chạy thật V1 có dòng mới, script dừng và báo danh sách, không tự chèn.

## 🏛️ Thiết kế
Một script chạy hết trong **một transaction**, mặc định chạy thử rồi ROLLBACK:
1. Kiểm `current_database()`, khóa các dòng liên quan, đối soát V1.
2. Ghi file khôi phục vào `backups/statement-v2-repair/` (không commit).
3. Đảo cấn trừ như `NetoffLedgerAdapter.reverse`; bỏ `cashflow_management_id` của phiếu garage.
4. Sửa ngày giờ, mã phiếu.
5. Tự kiểm mọi AC. Sai một điều kiện thì ROLLBACK.

Dùng SQL trực tiếp vì service cấn trừ phát sự kiện dựng lại bút toán và cần hóa đơn có ở V2. Thư mục `scripts/` được phép theo `netoff-write-boundary.spec.ts`.

Ghi thật cần `--apply --confirm=<tên DB>`. Có `--revert=<file>` để trả lại như cũ.

Dùng lại: `resolveScriptEnv`, `getWriteGuard` (`src/common/scripts/load-script-env.ts`); `vnDateOf`, `statementKey`, `dedupeKeyOf` (`helpers/statement-import.helper.ts`); `managementCodePrefix`; `findStatementGaps`.

## ✅ Tiêu chí nghiệm thu
| AC | Tiêu chí | Task |
|---|---|---|
| AC-1 | Đổi ngày đúng 274 dòng, đổi giờ 1.427 dòng ngân hàng và 178 dòng tiền mặt | 2.1.1, 4.1.1 |
| AC-2 | V1 và V2 bằng nhau về số dòng và tổng thu, chi từng tài khoản | 2.1.2, 4.2.1 |
| AC-3 | Số dư cuối 3 tài khoản không đổi; `findStatementGaps` trả `COMPLETE` (theo ngày giao dịch hoặc ngày ghi sổ) | 4.1.1, 4.2.1 |
| AC-4 | Mã phiếu không trùng, tiền tố khớp `trans_date`; `dedupe_key` không đổi | 2.1.1, 4.1.1 |
| AC-5 | 0 cấn trừ còn hiệu lực từ sao kê, 0 phiếu garage còn nối; đủ 2.017 dòng đảo | 2.1.2, 4.2.1 |
| AC-6 | Checksum bảng V1, công nợ, phân bổ, chi phí garage và các cột khác của phiếu garage không đổi | 4.1.1, 4.2.1 |
| AC-7 | Chạy lại lần hai không đổi gì; `--revert` trả về đúng checksum ban đầu | 4.1.1 |

## 📋 Task
Phase 1 (DB): không đổi schema. Phase 3 (Web): không có.

**Phase 2 — API** (`erp/erp-api/src/v2/modules/cashflow-vouchers-management/scripts/`)
- [x] **2.1.1 Quy tắc sửa (hàm thuần)** `[P0]`
  - Files: `[NEW]` `statement-v1-repair.plan.ts` (+spec)
  - DoD: đủ ca giờ VN, UTC, import đè, tiền mặt, sang tháng/năm, 2 ngoại lệ, trùng mã phiếu.
  - Verify: `bunx jest src/v2/modules/cashflow-vouchers-management/scripts`
- [x] **2.1.2 Script sửa, rã liên kết, đối soát, khôi phục** `[P0]`
  - Files: `[NEW]` `repair-statements-from-v1.ts`, `statement-v1-repair.sql.ts`
  - DoD: có chạy thử, `--apply --confirm`, `--revert`; gặp bút toán `PENDING`/`POSTED` hoặc V1 có dòng mới thì dừng.
  - Verify: `bunx jest src/v2/modules/cashflow-vouchers-management src/v2/modules/netoff-flow-finance`, `bunx tsc --noEmit`

**Phase 4 — QC và chạy thật**
- [x] **4.1.1 Diễn tập trên bản sao production** `[P0]`
  - Clone production sang DB tạm bằng `liouni-db`, xác nhận host và tên lane trước khi clone.
  - Chạy thử → ghi → kiểm AC → ghi lần hai → khôi phục → so checksum → ghi lại.
  - Gửi anh báo cáo, rồi xóa DB tạm do em tạo.
- [x] **4.2.1 Chạy thật trên `erp_greenway_production`** `[P0]`
  - **Chờ anh OK riêng** sau khi xem báo cáo 4.1.1. Chọn lúc không ai thao tác sao kê hoặc cấn trừ.
  - Backup toàn DB và kiểm file đọc được → chạy thử → ghi → kiểm AC bằng truy vấn chỉ đọc độc lập.
  - Không chạy smoke hay E2E trên production.
- [x] **4.3.1 Báo cáo và tri thức** `[P1]`
  - Xuất Excel: 274 dòng đổi ngày (cũ/mới), liên kết đã rã (để gắn lại), dòng chưa phân loại, dòng chưa có đối tác.
  - Cập nhật skill `cashflow-vouchers-management` (mục 1 đang ghi "168 dòng… chưa sửa") và note AFFiNE tương ứng.
  - Verify: `sync-agents.sh --check`, `validate-agent-system.sh`

## Ngoài phạm vi
- Sửa V1; chuyển hóa đơn V1 → V2; gắn lại liên kết.
- Staging và demo: script dùng lại được, nhưng mỗi DB cần OK riêng.
- Sửa 27 phiếu garage có ngày khác ngày sao kê: chỉ đưa vào báo cáo.
- Commit, push, deploy.

## Hoàn tác
`--revert=<file>` trả lại ngày giờ, mã phiếu, cấn trừ và liên kết garage. Chỉ dùng khi chưa có ai gắn lại; script kiểm và dừng nếu dữ liệu đã đổi. Lớp cuối là bản backup toàn DB.

## Plane (sau OK)
Story `[cashflow-vouchers] 6. Sửa ngày giờ sao kê V2, đối soát V1 và rã liên kết` và 5 task con, trong cycle 25/01–29/01/2027. Nếu số 6 đã dùng thì lấy số kế tiếp.

## ⏸️ Session Checkpoint
- **Plane**: Story KINDU-5369; task 2.1.1 = 5370, 2.1.2 = 5371, 4.1.1 = 5372, 4.2.1 = 5373, 4.3.1 = 5374.
- **Đã xong**: 2.1.1, 2.1.2, 4.1.1 (20/12/2026). Chưa commit.
- **Diễn tập**: `liouni-db` cần mật khẩu sudo nên dùng PostgreSQL 18 tạm ở localhost, restore từ `pg_dump` production (không có `uuid-ossp`, thay bằng hàm cùng tên). Ghi: 1.605 dòng (1.427 ngân hàng, 178 tiền mặt), đổi ngày 274, đảo 2.017 cấn trừ, gỡ 149 phiếu garage. Ghi lần hai: 0 thay đổi. Khôi phục: checksum 3 bảng về đúng ban đầu. Từ chối đúng khi sai tên DB, V2 bị sửa tay, V1 có dòng mới, có bút toán, có cấn trừ mới. Đã xóa DB tạm và bản dump.
- **Xem trước**: `backups/statement-v2-repair/xem-truoc-sua-sao-ke-v2.xlsx` (không commit).
- **Phát sinh**: thêm 2 ngoại lệ cho script trong `v2-legacy-tables-boundary.spec.ts`. Phiếu garage lệch ngày sao kê giảm từ 27 còn 18 sau khi sửa.
- **Chạy thật (20/12/2026)**: `erp_greenway_production` đã ghi, số liệu như diễn tập; kiểm độc lập đạt, chạy thử lần hai 0 thay đổi. Trước đó sửa kết nối SSL của script (env có cả `sslmode=require` và `DB_SSL=false`).
- **File (không commit)**: trong `backups/statement-v2-repair/` có bản dump trước khi sửa, file `revert-erp_greenway_production-*.json` và `ket-qua-sua-sao-ke-v2-production.xlsx`.
- **Active Task**: không còn, story đã Done; chưa commit. Còn lại ngoài phạm vi: gắn lại phiếu garage, chuyển hóa đơn V1 → V2 rồi cấn lại, sửa staging/demo.
