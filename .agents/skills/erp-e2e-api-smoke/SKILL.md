---
name: erp-e2e-api-smoke
description: Quy trình E2E/smoke cho erp-api. Gồm jest e2e (`*.e2e-spec.ts`, bun run test:e2e) và smoke script Node trên API đang chạy (test/smoke/*.smoke.mjs) cho luồng PR/PO nhân bản, garage và hóa đơn (nhập XML, PDF gốc). Dùng khi cần kiểm tra luồng nghiệp vụ end-to-end phía API.
---

# ERP API — E2E và Smoke

## 1. Hai loại kiểm tra

| Loại | Lệnh | Yêu cầu |
|---|---|---|
| Jest e2e (`test/*.e2e-spec.ts`, cấu hình `test/jest-e2e.json`) | `bun run test:e2e` | Boot app qua Nest testing module, cần DB test |
| Smoke trên API đang chạy (`test/smoke/*.smoke.mjs`) | `bun run test:smoke:clone`, `bun run test:smoke:procurement`, `bun run test:smoke:save-and-act` (orchestration save-and-submit/confirm/post, rollback, hoàn nhập), `bun run test:smoke:cases-garage-kanban` (đổi status xe sync/NATIVE, revert, công đoạn; cần `E2E_SYNC_BRANCH` = id chi nhánh ERP `branches_management` có xe KGARA_SYNC), `bun run test:smoke:garage-v2-branch-scope` (Garage V2 header `x-erp-branch-id` không bắt buộc: không header = mọi chi nhánh, header lọc đúng chi nhánh, khác chi nhánh 404, sai UUID 400, lọc `classification=OJ` trên board/tiến độ, tạo xe NATIVE có/không chi nhánh, công nợ/thu chi V2 không cần header; cần `E2E_ERP_BRANCH_IDS`=`<GR>,<GN>`, tùy chọn `E2E_OJ_BRANCH_ID`), `bun run test:smoke:garage-v1-no-branch` (Garage V1 chỉ đọc: không header vẫn trả mọi phiếu, header KGara cũ không thu hẹp, lọc phân loại OJ, công nợ/báo cáo không cần header, `dashboard` gọi thẳng KGara vẫn báo thiếu chi nhánh; tùy chọn `E2E_KGARA_BRANCH_ID`, `E2E_V1_EXPECTED_CASES` = số phiếu SQL `kgara_deleted_at IS NULL`), `bun run test:smoke:garage-cashflow-qr` (phiếu thu chi garage V1 lưu thông tin thanh toán QR: tạo phiếu thu kèm `qr*`, PUT một phần giữ field không gửi và rỗng thành null, BIN/số TK sai trả 400, BIN có khoảng trắng hai đầu được cắt và lưu, đọc lại qua list `column_filters`, gửi null để xóa; cuối script xóa phiếu đã tạo), `bun run test:smoke:garage-debts-legacy-split` (luồng LEGACY V1 → sổ nợ v2: phiếu thu V1 `payerType=KH` vượt nợ khách trên vụ có bảo hiểm → dòng CUSTOMER về 0, phần vượt trừ dòng INSURER, tổng sổ nợ = V1 `tienConPhaiThanhToan`; xóa phiếu thì hoàn lại; bắt buộc `E2E_CASE_ID` = vụ có CUSTOMER > 0 và INSURER > `E2E_RECEIPT_EXTRA` (mặc định 100000); cuối script xóa phiếu đã tạo), `node test/smoke/garage-debts-payable-split.smoke.mjs` (chỉ đọc: phải trả xem theo Đối tượng có "Vật tư kho" và NCC gia công TK 331 tách riêng, nhãn không còn mã giữ chỗ, tổng còn phải trả theo xe = theo đối tượng, chi tiết nhóm NCC trả 200; cần sổ nợ đã tách bằng `resync-garage-payable-costs.ts --with-allocations`), `node test/smoke/garage-cashflow-v2.smoke.mjs` (28 kiểm tra, CÓ GHI DB, chỉ DB test: trang thu chi garage V2 - list + summary Thu/Chi, dashboard, tab dự thu chi, `:id/allocations` 404; phiếu thu gắn phiếu DV → phân bổ đúng số tiền → sửa số tiền thì phân bổ cũ được đảo và áp lại → V1 thấy phiếu (`case_id`) → hủy thì công nợ trở lại, hủy lần 2 bị chặn; phiếu chi PENDING → APPROVED → PAID, không quay lại; xuất Excel job `COMPLETED` và file `PK`; mục E (KINDU-3125) cấn trừ 2 phiếu DV: tổng chia vượt → 400, tạo phiếu chia → `GET :id` có `caseSplits`, công nợ từng phiếu DV giảm đúng, V1 `/api/v1/greenway/cases/:id/settlements` có settlement id = id dòng chia, hủy thì trở lại; dọn bằng hủy soft), `node test/smoke/garage-cashflow-rules.smoke.mjs` (25 kiểm tra: luật phiếu R1-R5 ở v1 và v2, mirror hai chiều, xóa đối tác bằng null, lọc theo phương thức, nhóm quá hạn; tạo phiếu tag `SMOKE-RULES-<n>` không gắn vụ việc, dọn bằng DELETE v1 nên v2 còn dòng mirror `CANCELLED`), `bun run test:smoke:employee-leave` (nhân viên nghỉ việc thì tài khoản liên kết bị khóa: token cũ 401, refresh bị thu hồi, đăng nhập lại bị từ chối, mở lại khi còn nghỉ việc 400; cần tài khoản có quyền EMPLOYEES, ví dụ `E2E_TAO_EMAIL=ai-test-admin@example.com`; tiền tố `smoke-leave-`), `bun run test:smoke:users` (users-management V2, tiền tố `smoke-users-`), `bun run test:smoke:auth-sessions` (auth V2 `/api/v2/auth-sessions`: login, refresh xoay vòng, dùng lại token thu hồi, đua refresh, đổi mật khẩu/ngưng tài khoản thu hồi phiên, đổi token v1 sang v2, impersonate, v1 admin ghi qua v2; dùng `E2E_PASSWORD` với `E2E_TAO_EMAIL` (ai-test-tao); nhánh impersonate chỉ chạy khi tài khoản là `admin@liouni.com`, còn lại in INFO và bỏ qua; dọn `smoke-auth-<tag>-*` bằng SQL) | API đang chạy ở `E2E_API_URL`, DB đúng, tài khoản test |

Unit test (`bunx jest --forceExit`, hoặc scope hẹp `bunx jest --forceExit procurement`) vẫn là lớp kiểm tra chính trước commit.

## 2. Biến môi trường smoke

- `E2E_PASSWORD`: BẮT BUỘC. Script thoát mã 2 nếu thiếu. Không hardcode.
  - Nguồn: dòng `E2E_PASSWORD=` trong `erp-api/.env`. Mỗi lần chạy, nếu shell chưa có biến này thì tự đọc từ file đó, không hỏi người dùng. Không in giá trị, không ghi vào repo hay log.
- `E2E_API_URL`: BẮT BUỘC suy từ `PORT` trong `erp/erp-api/.env` (đọc bằng `sed -n 's/^PORT=//p' .env | head -1`, không in secret). Đặt `E2E_API_URL=http://localhost:<PORT>`. Không dùng mặc định cố định. Chỉ ghi đè khi người dùng yêu cầu rõ.
  - Quy tắc PORT API ↔ Web (dùng chung với `erp-e2e-playwright`):

| API `PORT` | Web port (`E2E_WEB_URL`) |
|---|---|
| 10001 | 5171 |
| 10002 | 5172 |
| 10003 | 5173 |

Cặp port không phụ thuộc workspace `repos-dev-0X`; chỉ phụ thuộc giá trị `PORT` trong `erp/erp-api/.env`.

  - `PORT` ngoài ba giá trị trên: dừng và hỏi người dùng trước khi chạy.
- `E2E_TAO_EMAIL` (mặc định `ai-test-tao@example.com`), `E2E_ADMIN_EMAIL` (mặc định `ai-test-admin@example.com`).

Ví dụ (từ `erp-api/`, lấy mật khẩu từ `.env`, không in ra):
`E2E_PASSWORD="$(sed -n 's/^E2E_PASSWORD=//p' .env | head -1 | tr -d "\"'")" bun run test:smoke:clone`.
Trước khi chạy: xác nhận `DATABASE_URL` trong `.env` không phải production và chạy `SELECT current_database();`.

## 3. Điều kiện trước khi chạy smoke

1. API chạy đúng `PORT` trong `.env`, và `E2E_API_URL` khớp `PORT` đó. Không chạy smoke trên DB production.
   - Luôn chạy code mới nhất: trước mỗi lần chạy smoke, tìm tiến trình đang nghe `PORT` (`ss -ltnp`). Nếu có, kiểm `readlink /proc/<pid>/cwd` phải là `erp/erp-api`, rồi dừng PID đó. Nếu cổng bị tiến trình của repo khác chiếm thì dừng và báo người dùng.
   - Sau khi cổng trống, chạy nền `bun run start:dev` trong `erp/erp-api` (`run_in_background`), chờ cổng nghe và log `Server đang chạy` (tối đa khoảng 120 giây).
   - Web (chỉ khi cần E2E UI): nếu `E2E_WEB_URL` (bảng ở mục 2) chưa nghe, tự chạy nền `bun run dev` trong `erp/erp-web` và chờ trả HTTP 200.
   - Chỉ dừng tiến trình có cwd là repo này (xem trên). Không dừng tiến trình của repo khác.
2. Trước khi ghi DB: `SELECT current_database();`, báo tên DB cho người dùng. Không suy ra DB từ tên file env.
3. Smoke tạo dữ liệu mới (tên có tag, số chứng từ mới). Dữ liệu này không tự dọn, nên ghi rõ trong báo cáo nếu người dùng cần dọn.

## 3b. Chi nhánh trong smoke Garage V2

- Từ 2026-11-25, Garage V2 (`cases-garage`, `debts-garage`, `debts-flow-garage`, `cashflow-vouchers-garage`) nhận header tùy chọn `x-erp-branch-id` = `branches_management.id`; header `x-kgara-branch-id` không còn tác dụng ở V2 (V1 vẫn dùng).
- Thu dư, chi dư, chi vượt phần NCC (2026-12-27, KINDU-4960): `garage-debts-v2` (57 kiểm tra) so thẻ với danh sách và công thức còn nợ; `garage-v2-branch-scope` (34 kiểm tra, có ghi, chỉ DB demo/test) so thẻ với danh sách theo từng chi nhánh.
- Env: `E2E_ERP_BRANCH_ID` / `E2E_ERP_OTHER_BRANCH_ID` (`cases-garage-v2`, `garage-workshop`, bỏ trống là không chi nhánh), `E2E_SYNC_BRANCH` (id ERP), `E2E_BRANCH_ID` (`garage-debts-v2`, tùy chọn; so V1/V2 thì chạy không chi nhánh vì V1 không lọc theo chi nhánh ERP).
- Staging `erp_greenway_staging` (từ 2026-11-28 là bản sao production, id chi nhánh đổi): PQ `6d37f290-b465-4af1-91b6-265ced4b30bb` (đang chứa toàn bộ xe), GR `24a3223b-fb69-4266-bae4-ba7dac601be6`, GN `0155ec21-e974-4591-abd3-0891ebee6d0b`. `garage-v2-branch-scope` cần chi nhánh A có xe: dùng `E2E_ERP_BRANCH_IDS=<PQ>,<GR>`. Id có thể đổi sau mỗi lần ghi đè DB; kiểm lại bằng `SELECT id, code FROM branches_management`.
- `garage-kgara-commission` (hoa hồng KGara theo đơn, task 4.3.1): mặc định chỉ đọc (16 kiểm: ca HH chung `GR-PDV2610-0004` V1 = V2 và số chuẩn, khách + bảo hiểm + chưa phân bên = tổng, sổ nợ NCC không gồm HH chung; ca môi giới đã trả `GR-PDV2610-0001`; Excel V1 có 3 cột hoa hồng). `-- --write` thêm 9 kiểm: phiếu 6.1 không gắn phiếu dịch vụ hoặc gắn phiếu không có HH môi giới bị 400; phiếu 6.1 Đã chi 100.000 trừ đúng dòng `COMMISSION_BROKER`, NCC không đổi; xóa thì trở lại. Xóa phiếu V1 để lại bản sao V2 `CANCELLED` và cặp phân bổ/đảo trong `debt_allocations_garage` (thiết kế chỉ ghi thêm), số dư không đổi. Env: `E2E_COMMISSION_CASE`, `E2E_COMMISSION_PAID_CASE`. Staging qua Tailscale: `E2E_API_URL=http://100.75.67.115:10013`.
- Smoke garage sau khi tách V2 khỏi V1 (2026-12-16, KINDU-4947): V2 tính độc lập nên các smoke so V1 (`garage-debts-v2`, `garage-dashboard-v1-v2`) chỉ in `INFO`/`LỆCH V1 (INFO)` kèm nguyên nhân (V2 trừ chiết khấu TK521 khỏi chi phí; V1 cộng trả dư vào "đã trả"; phiếu NATIVE; ngày hoàn thành sửa đè ở V2), không tính lỗi. Lỗi chỉ tính ở kiểm nhất quán của V2 (tổng quan = tổng tuổi nợ = danh sách, ròng = thu − trả, drill-down = thẻ). Smoke phải pass khi V2 trống.
- `garage-cashflow-qr` chạy trên API V2 (`/api/v2/cashflow-garage/vouchers`: POST, PATCH, GET `:id`, chọn tài khoản công ty V2, dọn bằng `cancel`). `garage-cashflow-v2` A2 đọc `/api/v2/cashflow-garage/overview` (`metrics`). `cases-garage-v2` gửi `customerPhone` thử theo `Date.now()` (tạo phiếu bắt buộc SĐT từ 2026-12-05), phiếu mới ở `QUOTED`, cuối bài xóa mềm khách tạo ra. `garage-v2-standalone`: đã thu cập nhật khi ghi/hủy phiếu thu V2, gắn/gỡ hóa đơn V2.
- Cập nhật 2026-12-22 (KINDU-5869): `garage-v2-branch-scope` đọc `GET /api/v2/branches/garage-default`; xe tạo không chọn chi nhánh phải nhận chi nhánh mặc định đó (không còn `branchId null`). `clone-procurement`: người tạo hủy PR (người duyệt chỉ duyệt/từ chối). `branches-management`: không gửi `employeeCode` (mã do hệ thống cấp).
- Mọi smoke phải kết thúc bằng `process.exitCode = failed.length ? 1 : 0` (hoặc `process.exit(1)` khi lỗi) để CI/agent nhận ra FAIL; `procurement` và `clone-procurement` đã bổ sung 2026-12-22.
- Bộ chạy sau mỗi thay đổi garage: `garage-cashflow-v2`, `garage-cashflow-rules`, `opex-garage`, `garage-v2-standalone`, `garage-debts-v2`, `garage-cashflow-qr`, `cases-garage-v2`, `garage-dashboard`; `garage-v2-branch-scope` cần `E2E_ERP_BRANCH_IDS` (2 chi nhánh).

## 4. Cách báo kết quả

- Báo số kiểm tra PASS/FAIL lấy từ lần chạy hiện tại (ví dụ `TOTAL 55, FAILED 0`), kèm scope đã chạy.
- Nếu không chạy được (thiếu API, thiếu mật khẩu), nói rõ là chưa chạy và lý do.

- Thay đổi có màn hình đi kèm thì E2E web phải trả về trang HTML dạng lưu đồ: `erp/erp-web/.agents/skills/e2e-flow-page/SKILL.md`. Chỉ có API thì ghi `Trang E2E: N/A (chỉ API)` và giải thích bằng một ví dụ request và response thật, đã bỏ token và dữ liệu khách.

## 5. Thêm smoke mới

- Đặt vào `test/smoke/<ten>.smoke.mjs`, đọc cấu hình từ biến môi trường như hai script có sẵn.
- Thêm script `test:smoke:<key>` vào `package.json`.
- Kỳ vọng phải khớp quy tắc nghiệp vụ hiện tại. Ví dụ: PO garage duyệt tắt thì `submit` đi thẳng sang APPROVED; PO submit cần `supplierId` (UUID); PATCH phiếu không phải DRAFT trả 409; từ chối chuyển REJECTED, không về DRAFT.

- Bước nhận hàng GR (mục 7b của `procurement.smoke.mjs`): route GR (`/api/v2/garage-goods-receipts`, CRUD bọc `{ message, data }`; `save-and-post`, `post`, `cancel` trả `FlowResult` và đòi `Idempotency-Key`), GR phải cùng NCC và chi nhánh với PO, PO phải ISSUED. Sổ tồn kiểm bằng SQL trên `garage_stock_transactions` (document_type `GOODS_RECEIPT_GARAGE`: dòng `RECEIPT` khi post, `RECEIPT_CANCEL` khi cancel) và `garage_stock_balances`; smoke là HTTP nên không đọc DB.

## Smoke hợp đồng flow và bút toán (2026-12-19, module `v2-layers`)

- `NETOFF_SMOKE_WRITE=1 node test/smoke/netoff-flow-finance.smoke.mjs` (CÓ GHI DB): thêm J2 (ba lệnh cùng khóa gửi đồng thời chỉ ghi một lần) và K (bút toán chờ duyệt được dựng lại sau khi cấn và sau khi đảo).
- `bun run test:smoke:approvals-inbox` (49 kiểm tra, CÓ GHI DB thử): hộp "Chờ tôi duyệt" `/api/v2/approvals-inbox`. 401 khi chưa đăng nhập, 400 khi tham số sai, `/count` khớp danh sách theo từng loại, sắp mới nhất trước; tạo đề nghị mua Garage `E2E-INBOX <mã>` rồi gửi duyệt thì người duyệt thấy, người tạo không thấy, duyệt xong thì biến mất. Dữ liệu thử ở trạng thái đã duyệt, không xóa. Lần chạy 2026-12-23 trên `erp_demo`: TOTAL 49, FAILED 0.
- `bun run test:smoke:garage-order-payment` (23 kiểm tra; nhóm E: tạo hóa đơn mua `E2E`, gắn vào đơn đã nhận hàng qua `PATCH :id/supplier-invoice`, bút toán `INVOICE` tự `PENDING` với vế đảo sổ không hóa đơn đúng số đã nhận, gỡ thì dựng lại, cuối gỡ và xóa hóa đơn thử, CÓ GHI DB thử, KINDU-6071): đơn mua Garage có dòng `EXPENSE` (dùng ngay): tạo, phát hành, xác nhận đã nhận không qua kho, lập phiếu chi gắn đơn (chặn khi đơn chưa phát hành, vượt số còn phải trả, nội dung chi phí vận hành), `payment_status` theo phiếu `PAID`, bút toán `PURCHASE_ACCEPTANCE` và `GARAGE_PAYMENT` tự sinh `PENDING`, hủy phiếu thì bút toán được gỡ. Dữ liệu thử tiền tố `E2E`, phiếu chi được hủy ở cuối. Lần chạy 2026-12-23 trên `erp_demo`: ALL 17 PASSED.
- `POSTING_SMOKE_WRITE=1 bun run test:smoke:posting-refresh` (CÓ GHI DB): sửa dòng sổ quỹ và sửa hóa đơn thì bút toán chờ duyệt đổi theo. Sự kiện chỉ dựng lại bút toán đã có, không tạo mới, nên smoke gọi `sync` trước.
- `garage-debts-legacy-split` kiểm phiếu thu V1 trừ sổ nợ V2, không còn đúng từ khi V2 tách khỏi V1 (KINDU-4905): không chạy.

## Smoke khóa đồng bộ KGara (2026-12-21, KINDU-5634)

- `node test/smoke/garage-case-amount-columns.smoke.mjs` (KINDU-5774, chỉ đọc, từ chối DB production): trên trang 50 phiếu của `GET api/v2/cases-garage` kiểm chưa thuế + thuế = tổng phải thu, phụ tùng/dịch vụ khớp Σ dòng còn hiệu lực trong DB, đa số phiếu có báo giá khớp `quote_detail.preTaxAmount` (in số phiếu lệch), nhận đủ 17 summary, sắp `-partsAmount` giảm dần. Từ KINDU-5811: mỗi giá trị `receivableStatus` / `payableStatus` (pageSize 200) chỉ trả phiếu đúng điều kiện đã thu (đã trả) so với tổng, các nhóm không trùng phiếu, giá trị lạ bị bỏ qua (tổng bằng list không lọc). Từ KINDU-5837: `receivableStatus=[UNPAID,PARTIAL]` = tổng hai nhóm; 4 cột tách phải trả cộng bằng `payableAmount`, 10 phiếu khớp `costBreakdown` của `GET :id/gross-profit` (other + unreconciled = Khác), phiếu chưa có chi phí null cả 4, API bỏ qua khóa tổng của 4 cột, in thời gian sắp `-payablePartsAmount` và lọc `payableCommissionAmount > 0`. Từ KINDU-6857: ba khóa tình trạng thu (cả phiếu, khách, bảo hiểm) kiểm theo số còn phải thu, có nhóm `NOT_COMPLETED`. API nghe trên IP Tailscale thì đặt `E2E_API_URL=http://<ip>:<PORT>`.
- `node test/smoke/garage-kgara-sync-off.smoke.mjs` (API chạy KHÔNG đặt `KGARA_API_ENABLED`): các `POST` đồng bộ trả 410, `GET` trạng thái 200, không sinh `sync_runs`, phiếu chưa tải chi tiết vẫn mở được. Từ KINDU-5733 script tự nhận chế độ qua `sync/status.enabledAccounts`: khóa hết thì mọi `POST` 410; `KGARA_SYNC_ACCOUNTS=OJ` thì V1 và TK1 (`accountKeys=['MAIN']`, phiếu GR-*) vẫn 410 và script không gửi lệnh đồng bộ OJ (tránh gọi KGara thật). Kiểm thêm `accountKeys` sai = 400, `caseSource` sai = 400, `REGULAR` + `KGARA_OJ` = tổng và hai tập rời nhau. Chạy chế độ OJ bằng một `node dist/main` riêng (`PORT=<port khác> KGARA_SYNC_ACCOUNTS=OJ`, không build lại `dist/` nên không làm API watch của anh restart), dừng đúng pid sau khi chạy.
- `garage-cost-export` và `garage-date-parity` gặp 410 thì bỏ qua phần đồng bộ.

## Smoke danh mục tài khoản V2

`test/smoke/chart-of-accounts-management.smoke.mjs`: cần `E2E_PASSWORD`, `COA_SMOKE_WRITE=1` (ghi DB dev/demo, tự dọn bằng xóa mềm).

## Smoke đối chiếu thu chi phiếu dịch vụ (2026-12-17, KINDU-4995)

- `node test/smoke/garage-web-reconciliation.smoke.mjs` (2026-12-31, KINDU-7013; chỉ ghi nháp của `ai-test-admin` rồi trả lại): phiên đối soát web mở theo kỳ, mở lại cùng phiên, lưu nháp, 409 khi sai version, người khác bị 403, làm mới giữ ô đã điền, nháp trống thì 400.
- `GARAGE_RECON_SMOKE_WRITE=1 node test/smoke/garage-case-reconciliation.smoke.mjs` (CÓ GHI DB và R2, chỉ DB test): tạo hóa đơn smoke nháp chiều Ra qua `POST /api/v2/invoices` → tải file một PDV còn phải thu (kiểm tiêu đề `(*)`, ghi chú, hàng 2 `VD`, `ySplit: 2`, hàng 3 là dòng PDV `CASE:` in đậm đủ cột "Chi tiết trong kỳ" và Hóa đơn đã gắn, sheet `Hóa đơn`) → điền 1 phiếu thu 1.000 vào dòng trống (bỏ qua dòng `CASE:`) và hóa đơn smoke vào sheet `Hóa đơn` → xem trước 1 `CREATE` + 1 `LINK_ADD` INVOICE → áp dụng, công nợ PDV giảm 1.000, phiếu `PAID` nguồn `RECONCILIATION`, hóa đơn đã gắn, áp lần 2 bị chặn → lịch sử theo PDV, tải lại file → lô 2 (F): điền Mã dòng tiền cho phiếu vừa tạo → `LINK_ADD` MANAGEMENT → áp, hoàn tác → dry-run rồi hoàn tác lô 1, công nợ trở lại, phiếu `CANCELLED`, hóa đơn gỡ. `finally` hoàn tác lô 2, hủy phiếu, gỡ và xóa mềm hóa đơn smoke.
  - KINDU-5149 (2026-12-18, ALL PASS trên `erp_demo`): B2 kiểm `review` (nhóm PDV, dòng `CREATE` sheet RECON, dòng `LINK` sheet INVOICE, không lỗi); G tải file mới, điền phiếu thu có Mã dòng tiền `SMOKE-KHONG-CO-*` → 1 `CREATE` có `warning` ("không tồn tại", gợi ý "Sổ dòng tiền"), dòng review `WARNING`, không lỗi → áp: phiếu `PAID` không có `cashflowManagementId` → hoàn tác; `finally` hoàn tác hoặc hủy phiếu còn sót.
    - KINDU-5162 (2026-12-18, ALL PASS trên `erp_demo`): H điền 2 phiếu (dòng trống của PDV + 1 dòng dự phòng có Mã PDV), upload 2 lần → lô đầu `DISCARDED`; `discard` lô sau → `DISCARDED`, bỏ lại/áp lô đã bỏ 409; upload lần 3, áp 1/2 → lịch sử `appliedCount` 1, `changeCount` 2, `hasResultFile`; `file?variant=result` có cột "Kết quả" ("Đã áp dụng", "Bỏ qua"), tên `-ket-qua`; hoàn tác rồi vẫn tải được; `finally` hoàn tác hoặc hủy phiếu còn sót.
    - KINDU-5193 (2026-12-21, ALL PASS trên `erp_demo` sau migration `20261221120000`): `call()` đọc `FlowResult` (`data`, `issues`) của apply, discard, revert.
- `NETOFF_SMOKE_WRITE=1 bun test/smoke/netoff-reconciliation.smoke.mjs` (CÓ GHI DB và R2, chỉ DB test), KINDU-5193 (2026-12-21, ALL PASS trên `erp_demo`): tải file sao kê → xem trước 2 thay đổi → F1 upload lại, lô trước `DISCARDED` → F2 bỏ lô tay, bỏ lại hoặc áp lô đã bỏ 409 → C áp (`FlowResult` không issue), áp lần hai 409 → D lịch sử 2/2, `hasResultFile`, `file?variant=result` có cột "Kết quả" ghi "Đã áp dụng" → E hoàn tác.
- `node test/smoke/garage-outsourced-services.smoke.mjs` (CÓ GHI DB, chỉ DB test): mã hàng tự đặt theo loại (DV-, HH- cho phụ tùng, VT-), ba lần tạo cùng lúc không trùng, thiếu loại 400, trùng mã 409; phiếu có dòng GCN tính đúng tiền gia công và lãi; phiếu KGara `E2E_KGARA_CASE_CODE` có tiền GCN theo dòng. Cuối script xóa mềm dữ liệu thử; số thứ tự mã đã cấp không dùng lại. PASS ngày 2026-12-22 trên `erp_greenway_staging`.
- `node test/smoke/garage-case-code.smoke.mjs` (CÓ GHI DB, chỉ DB test, KINDU-5060): `next-code` MAIN/`?classification=OJ` ra `GR-PDVYYMM-XXXX`/`OJ-PDVYYMM-XXXX` (YYMM giờ VN) → tạo phiếu không gửi mã → tạo lại (như nhân bản) ra số +1, không `Copy` → phiếu OJ ra dãy OJ → 3 phiếu tạo song song không trùng → mã nhập tay được giữ. `finally` xóa mềm phiếu và khách thử. Chỉ dùng phiếu do smoke tạo.
- Bố cục mới (2026-12-18, KINDU-5104): smoke đọc tiêu đề ở dòng 4 (`RECON_HEADER_ROW`), dòng PDV từ dòng 6; kiểm thêm `ySplit 4`/`xSplit 2`, dòng 1 có `SUM(`, dòng 3 có nhãn `VÙNG ĐIỀN` và `CHỈ XEM`, cột điền đứng trước cột xem, dòng phiếu/dòng trống `outlineLevel 1` (A1e, A2c). PASS toàn bộ ngày 2026-12-18 trên `erp_demo` (F SKIP như cũ).
- Bước F chọn PDV còn nợ mà chi nhánh có dòng sao kê thu ≥ 1.000.000; không có thì in `SKIP F` (không tạo dòng tiền giả vì API dòng tiền không xóa được một dòng tạo tay). Trên `erp_demo` mọi PDV còn nợ thuộc chi nhánh không có sao kê nên F bị SKIP; phần gắn sao kê do integration spec phủ.
- Smoke không gửi header chi nhánh. Khi server chỉ nghe IP Tailscale, đặt `E2E_API_URL=http://<IP>:<PORT>`.
- 13/13 PASS ngày 2026-12-17 trên `erp_demo`; bản KINDU-5023: ALL PASS 20/20 (F SKIP) ngày 2026-12-17 trên `erp_demo`. Staging `erp_greenway_staging` (API container cổng 10013, `1f35d82e`): ALL PASS 23/23 có cả bước F ngày 2026-12-17. F3/F4 so `cashflowManagementId` của phiếu với id dòng tiền (API chi tiết phiếu không trả mã dòng tiền).

## Smoke nhập XML hóa đơn qua V2 (2026-12-18, module `invoices-v2-actions`)

- `node test/smoke/einvoice-xml-import.smoke.mjs` (CÓ GHI DB và R2, chỉ DB demo/dev): cần `E2E_PASSWORD`, `E2E_API_URL`, `SMOKE_DATABASE_URL` (DB của đúng API đang chạy; script in `current_database()`). Nhập lại XML thật của một HĐ IN → `DUPLICATE`, không sinh bản mới; bản sao số HĐ giả + PDF cùng tên → `finance_invoices` có HĐ mới nguồn `XML`, V1 cùng id và cùng XML/PDF; `runId` sai dạng → 400. Cuối script xóa mềm HĐ giả ở cả V2 và V1.
- API chạy cron tắt (`ENABLE_CRON=false`, `ENABLE_INVOICE_CRON=false`) và không dùng chung `dist/` với API của người dùng.
- Sau smoke chạy `bun scripts/verify-invoice-mirror.ts <env>` (chỉ đọc).

## Smoke lượt đồng bộ và route V2 (2026-12-18, module `einvoice-sync-runs`)

- `EINVOICE_SMOKE_WRITE=1 node test/smoke/einvoice-sync-runs.smoke.mjs` (CÓ GHI DB, gọi Cổng Thuế thật, chỉ DB demo/dev, API cron tắt). Cần `E2E_PASSWORD`, `E2E_API_URL`, `SMOKE_DATABASE_URL` (script in `current_database()`); tùy chọn `EINVOICE_SMOKE_DAYS` (mặc định 7), `EINVOICE_SMOKE_DIRECTION` (mặc định OUT), `E2E_LIMITED_EMAIL` (mặc định `ai-test-tao`).
- Kiểm: không token → 401; tài khoản thiếu quyền → 403 qua `PUT portal/config` body rỗng (không side effect; tài khoản có quyền thì SKIP); SSE `runs/stream`; `POST portal/sync` có `runId`, gọi lần hai ngay → 409 kèm `runId`; `runs?status=running`; `runs/:id` đúng meta; dòng log trong DB liền 1..n khớp `last_seq`; seq từ SSE = DB; `lines?afterSeq`; id lạ 404; `POST original-pdf/runs` (không có HĐ thiếu PDF thì SKIP).
- Kiểm tay thêm: dừng API giữa lượt rồi chạy lại → lượt thành `interrupted`.
- Lần chạy 2026-12-18 trên `erp_demo`: ALL PASS, SKIP 403 (`ai-test-tao` có quyền sửa) và PDF (không có HĐ thiếu PDF trong khoảng).

## Smoke PDF gốc NCC và hardening nhập XML (2026-12-18, module `invoices-v2-hardening`)

- `EINVOICE_SMOKE_WRITE=1 node test/smoke/einvoice-original-pdf.smoke.mjs` (CÓ GHI DB và R2, chỉ DB demo/dev; thiếu `EINVOICE_SMOKE_WRITE=1` thì dừng). Cần `E2E_PASSWORD`, `E2E_API_URL`, `SMOKE_DATABASE_URL` (script in `current_database()`).
- Phần A (nhập XML): A1 cùng số khác ký hiệu → tạo HĐ mới; A2 hai lượt nhập song song cùng file → 1 dòng V2, 1 dòng V1; A3 ZIP 501 file → 400, không ghi gì; A4 terminal có dòng `pdf` của hook trước dòng `done`.
- Phần B (PDF gốc): B1 HĐ OUT tải qua S-Invoice, V1 = V2; B2 HĐ IN lỗi có lý do, V1 = V2; B3 `lookup-info`; B4 lượt theo kỳ (`sync-advanced` với `runId`), gọi chồng → 409, phiên V1 `completed`; B5 tải lên file không phải PDF → 400, `manual_upload` giữ nguyên khi tải lại.
- B1 gọi API đọc file của Viettel S-Invoice bằng cấu hình `sinvoice_configs` của DB. Chạy trên DB demo/dev có cấu hình thật thì chỉ dùng một vài HĐ.
- Dọn: xóa mềm HĐ giả ở V2 và V1. Sau smoke chạy `bun scripts/verify-invoice-mirror.ts <env>`.
- API smoke nên dùng bản build riêng (`tsc -p tsconfig.build.json --outDir <thư mục riêng>` + `tsc-alias`), không chạy `start:dev` thứ hai dùng chung `dist/` với API đang chạy của người dùng.

## Smoke chẩn đoán PDF gốc (2026-12-18, module `invoices-original-pdf-in`)

- `EINVOICE_SMOKE_WRITE=1 node test/smoke/einvoice-original-pdf-diagnostics.smoke.mjs` (CÓ GHI DB và R2, gọi cổng NCC thật; script dừng nếu `current_database()` khác `erp_demo`). Cần `E2E_PASSWORD`, `E2E_API_URL`, `SMOKE_DATABASE_URL`; API build riêng, cron tắt.
- Kiểm: P1 tải lại HĐ HILO lỗi → `provider_original`; P2 HĐ NCC có captcha (BKAV, Thái Sơn, VNPT) → `pdf_fail_kind = manual`, `pdf_attempts` không tăng khi tải tay; P3 `lookup-info` có `pdfFailKind`, `pdfAttempts`, `pdfAttemptedAt`; P4 gọi chồng `original-pdf/runs` → 409 kèm `runId`. In bảng trước/sau theo `provider_code` × `pdf_source` × `pdf_fail_kind`.
- Lần chạy 2026-12-18 trên `erp_demo`: ALL PASS; HILO lỗi 11 → 0. Job tải bù chạy một lần với `ORIGINAL_PDF_BACKFILL_LIMIT=10`: OUT 10/10, IN 1/10 (9 HĐ `manual`, chủ yếu do bucket demo thiếu XML), hai lượt `trigger = cron`, `status = done`.

Smoke PDF gốc VinFast (KINDU-5260):

- `EINVOICE_SMOKE_WRITE=1 VINFAST_SMOKE_LIMIT=5 node test/smoke/einvoice-original-pdf-vinfast.smoke.mjs` (CÓ GHI DB và kho file, gọi cổng VinFast thật; dừng nếu `current_database()` khác `erp_demo`). Cần `E2E_PASSWORD`, `E2E_API_URL`, `SMOKE_DATABASE_URL`; API build riêng chạy bằng `bun dist/main.js`, cron tắt. Giới hạn ≤ 10 HĐ mỗi lần để không dồn cổng.
- Chọn HĐ VinFast mua vào có `xml_file_key`, chưa có PDF, ưu tiên HĐ từng `manual`, bỏ HĐ có lỗi "không đọc được tệp XML". Kiểm V2 `lookup-info` trả `VINFAST` + link SearchByFkey; V1 HĐ có XML tải được ≥ 60% và không còn `manual`. HĐ thiếu XML trên kho chỉ in INFO.
- Lần chạy 2026-12-18 trên `erp_demo`: ALL PASS; 4/4 HĐ có XML tải được PDF gốc (2,6–4,9 s mỗi HĐ). Bucket demo thiếu XML của phần lớn HĐ VinFast nên các HĐ đó vẫn `manual`.

## Smoke tách tài khoản theo chi nhánh và hóa đơn (2026-12-20)

`DIMENSION_SMOKE_WRITE=1 bun run test:smoke:account-dimensions` (31 kiểm tra, CÓ GHI DB dev/demo): mã số chi nhánh, bật tách và sinh con trên cây tạm `SMK*`, chạy lại không sinh trùng, khóa sửa/xóa con, khóa đổi mã số, nhóm hàng và tài khoản hiệu lực; cuối bài tắt tách và xóa mềm. Không bật tách trên tài khoản thật nên không kiểm chặng hạch toán (đã có unit spec). API dev nghe IP Tailscale thì đặt `E2E_API_URL` tương ứng.

## Smoke phiếu dịch vụ trừ kho (2026-12-20, module `garage-stock-flow`)

`GARAGE_STOCK_SMOKE_WRITE=1 bun run test:smoke:garage-stock-flow` (35 kiểm tra; gồm chi nhánh mặc định, ngăn tồn, bút toán nhập khác và bút toán phiếu dịch vụ hoàn thành, CÓ GHI DB dev/demo; dừng nếu `current_database()` khác `SMOKE_EXPECT_DB`, mặc định `erp_demo`). Cần `E2E_PASSWORD`, `SMOKE_DATABASE_URL` (chỉ đọc sổ bút toán và tồn), API chạy với `GARAGE_CASE_STOCK_ISSUE_FROM` đã đặt và cron tắt. Kiểm: nhập tồn, phiếu sang Đang sửa sinh phiếu xuất ghi sổ và tồn giảm, phiếu có nguồn không sửa hay hủy tay (400), bút toán chờ duyệt Nợ 632 / Có 156 đúng số tiền, thiếu tồn và mã lạ ở nháp kèm lý do, sửa số lượng khi phiếu xuất đã ghi sổ và tồn rời không đủ thì vẫn thay được phiếu (hoàn trước, xuất sau), xóa phiếu thì kho hoàn và bút toán bị từ chối, phiếu nháp chờ tự ghi sổ lại khi phiếu dịch vụ sang Hoàn thành lúc đã đủ tồn. Dọn: xóa mềm phiếu, khách, mã hàng, nhóm hàng; hủy phiếu nhập. Còn lại phiếu kho `CANCELLED` và bút toán `REJECTED`. Lần chạy 2026-12-20 trên `erp_demo`: TOTAL 32, FAILED 0.

## Smoke kho hóa đơn garage (2026-12-20, module `garage-stock-flow` Chặng B)

`GARAGE_STOCK_SMOKE_WRITE=1 bun run test:smoke:garage-invoice-stock` (24 kiểm tra, CÓ GHI DB dev/demo; dừng nếu `current_database()` khác `SMOKE_EXPECT_DB`, mặc định `erp_demo`). Cần `E2E_PASSWORD`, `SMOKE_DATABASE_URL` (chỉ đọc sổ), API chạy với `GARAGE_INVOICE_STOCK_FROM` đã đặt và cron tắt. Kiểm: hóa đơn mua tạo qua `POST api/v2/invoices` có hai dòng đều chờ ghép (mã trên dòng hóa đơn là mã phân loại, không tự ghép), ghép với mã lạ trả 400, ghép tay thì ghi sổ ngay và tồn hóa đơn tăng trong khi tồn thật không đổi, quét lại không ghi trùng, hóa đơn bán có dòng trùng tên đã học tự ghép và ghi giảm, dòng bán vượt tồn ở `SHORT` kèm lý do, danh mục xuất hóa đơn trả `realQtyOnHand`, thẻ kho có số hóa đơn, bỏ qua dòng, đưa dòng đã ghi sổ về chờ ghép thì sổ đảo và quét lại thì tự ghép lại, sửa tay hóa đơn mua giữ nguyên dòng thì sổ không đổi, sửa số lượng thì sổ đảo rồi ghi lại, xóa hóa đơn rồi quét lại thì sổ về 0. Dọn: xóa mềm hai hóa đơn và mã hàng; còn lại dòng sổ đã đảo, liên kết và một tên đã học của mã thử. Lần chạy 2026-12-20 trên `erp_demo`: TOTAL 24, FAILED 0.

## Smoke hóa đơn thay thế bù phiếu nhập (2026-12-24, KINDU-6199)

`GARAGE_STOCK_SMOKE_WRITE=1 bun run test:smoke:garage-invoice-offset` (15 kiểm tra, CÓ GHI DB dev/demo; env như smoke `garage-invoice-stock`, thêm `E2E_TAO_EMAIL` mặc định `ai-test-tao`). Dựng mã hàng, đề nghị mua, đơn mua, phiếu nhập không hóa đơn và hóa đơn mua; kiểm ghép thay thế không học tên, lọc `substitute`, gợi ý phiếu nhập, các ca 400 (vượt số lượng, chưa đánh dấu thay thế), bù 3 thì ngăn Y=0 còn 1 và Y=1 có 3, gửi lại không chuyển ngăn lần hai, bút toán hóa đơn có vế đảo Y=0 mang nhà cung cấp của phiếu nhập, gỡ bù, xóa hóa đơn rồi quét lại. Dọn: xóa mềm hóa đơn, hủy phiếu nhập, xóa mềm mã hàng; đề nghị mua và đơn mua thử còn lại.

## Smoke TK tiền theo chi nhánh, chuyển giữa sổ, B03 (2026-12-22, KINDU-5930/5931)

`CASHFLOW_BOOKS_SMOKE_WRITE=1 node test/smoke/cashflow-money-books.smoke.mjs` (15 kiểm tra, CÓ GHI DB dev/demo). Bật tách và sinh TK con 1111/1121/1388 (giữ lại sau bài vì là cấu hình thật). Trên một dòng thu CUSTOMER_PAYMENT của sổ quỹ (hoặc `E2E_CASHFLOW_ID`): gán chi nhánh của sổ, Có HĐ → vế tiền `1111<CN>1`, không 1388; Không HĐ → cặp `1388<CN>1` Có / `1388<CN>0` Nợ, mỗi (CN, Y) tự cân; Loại sổ quản trị → `1111<CN>0`, không 1388; mục đích sai chiều 400; nhóm tự suy. B03: đủ chỉ tiêu, 70 = số dư danh mục cuối năm, 50 = 20 + 30 + 40. `finally` trả Loại sổ, chi nhánh, trạng thái hóa đơn, mục đích rồi sync lại. PATCH sổ quỹ phải gửi `accountingAccountId`. Lần chạy 2026-12-22 trên `erp_demo`: 15/15 PASS.
- Cập nhật 2026-12-24 (KINDU-6105): `rbac-branch-scope` (`bun run test:smoke:rbac-branch-scope`, 35 kiểm tra) tạo vai trò có `conditions.branchIds` của ĐT và tài khoản `ai-test-branch-<tag>@example.com`, kiểm 6 tài nguyên dùng chung bảng chỉ trả dữ liệu ĐT, chi nhánh khác bị 403, route chưa rà bị 403, lưu `branchIds` sai bị 400. Cuối bài xóa vai trò và vô hiệu hóa tài khoản; không ghi dữ liệu nghiệp vụ.
- Cập nhật 2026-12-24 đợt 2 (KINDU-6105): `rbac-branch-scope` lên 51 kiểm tra. Thêm: dòng hóa đơn 200 và ít hơn toàn công ty, zip preview không lọt hóa đơn chi nhánh khác, `sync-detail` hóa đơn chi nhánh khác 403, ghép điều chỉnh 403, `/branches` kèm cờ lọc chặt chỉ trả một chi nhánh, số dư và khoảng thiếu sao kê của tài khoản chi nhánh khác 403, B03 với `?branchId` chi nhánh khác 403, tạo tay trên tài khoản chi nhánh khác 403 (bị chặn trước khi ghi).
- Cập nhật 2026-12-24 đợt 3 (KINDU-6105): `rbac-branch-scope` lên 52 kiểm tra, thêm sơ đồ chứng từ liên kết của hóa đơn chi nhánh mình trả 200 và nút bị che không lộ số tiền, đối tác.
- Cập nhật 2026-12-24 (KINDU-6134): `rbac-branch-scope` lên 56 kiểm tra. Thêm công nợ V2 `api/v2/invoice-debts-finance`: danh sách 200, số đối tác và tổng tiền của người giới hạn bằng số của admin khi khóa ĐT và ít hơn toàn công ty, gửi chi nhánh khác 403, `column-options` 200.
- Cập nhật 2026-12-24 (KINDU-6173): `rbac-branch-scope` lên 58 kiểm tra. Thêm sổ chi tiết công nợ `ledger-lines`: người giới hạn chỉ thấy dòng của chi nhánh mình, gửi chi nhánh khác 403.
- Cập nhật 2026-12-24 (KINDU-6189): `rbac-branch-scope` lên 59 kiểm tra, thêm bước công nợ V2 xem gộp theo nhóm liên kết (`group_links=1`): tổng số dư giữ nguyên và không nhiều dòng hơn khi không gộp.

### Bổ sung 2026-12-24 (KINDU-6215)

Smoke `garage-invoice-offset` nay có 23 kiểm tra. Thêm: C3–C5 kho hóa đơn theo món ghi trên hóa đơn (món `HD-…` tồn 5, danh mục mặc định ẩn, 400 khi chọn sai loại món), E6 hủy phiếu nhập đang được bù trả 400 nêu số hóa đơn, H1–H3 xuất kho 3 rồi bù 3 (1 chuyển ngăn, 2 ghi đã xuất; bút toán có `OFFSET_ISSUED` và mỗi sổ tự cân nhờ 1388), Z2 kho hóa đơn của món trên hóa đơn về 0. Smoke tự xóa món `HD-…` và tên đã học của nó.

### Smoke `garage-invoice-accrual` (2026-12-25, KINDU-6234)

`GARAGE_STOCK_SMOKE_WRITE=1 bun run test:smoke:garage-invoice-accrual` (14 kiểm tra, CÓ GHI DB dev/demo; env như `garage-invoice-offset`). API phải chạy với `GARAGE_INVOICE_ACCRUAL_FROM` và `GARAGE_CASE_STOCK_ISSUE_FROM` không muộn hơn hôm nay. Kiểm phiếu nhập ghi 335, hóa đơn lệch giá và khớp giá, phiếu dịch vụ ghi 3387, hóa đơn bán tất toán, gỡ hóa đơn, bảng số dư chờ hóa đơn; cuối bài không còn bút toán hiệu lực của chứng từ thử.

### Smoke nhiều kho và điều chuyển Garage (2026-12-25, KINDU-6243)

`GARAGE_STOCK_SMOKE_WRITE=1 bun run test:smoke:garage-warehouses` (21 kiểm tra, CÓ GHI DB dev/demo; env như `garage-invoice-stock`). Kiểm: danh mục kho, nhập mặc định vào kho chính, chuyển trong chi nhánh, xuất lấy kho xưởng trước, gửi và nhận khác chi nhánh kèm bút toán, hủy trả hàng về. Tự dọn; còn lại phiếu đã hủy và dòng sổ của mã thử.

`GARAGE_VOUCHER_NO_WRITE=1 bun run test:smoke:garage-voucher-no` (21 kiểm tra, CÓ GHI DB dev/demo rồi tự dọn; cần `E2E_PASSWORD`, `SMOKE_DATABASE_URL`). Kiểm: tạo 10 phiếu cùng lúc cho phiếu nhập mua hàng, nhập, xuất, điều chỉnh, điều chuyển kho, đủ 10 số khác nhau; số tự gõ được giữ, trùng thì 409.

`CASHFLOW_VOUCHER_NO_WRITE=1 bun run test:smoke:cashflow-voucher-no` (10 kiểm tra, CÓ GHI DB dev/demo rồi tự dọn; env như trên). Kiểm: 15 lệnh cùng lúc (nhiều hơn 10 kết nối DB của API) cho phiếu thu, phiếu chi Garage, dòng ngân hàng, dòng sổ quỹ; hai lệnh cùng gõ một mã; hai người import cùng ngày; import lẫn nhập tay để bắt khóa chéo; thời gian chờ khi import 500 dòng. Phiếu thu chi thử còn lại ở trạng thái Đã hủy.

## Smoke phiếu nhập ba trạng thái hóa đơn (2026-12-25, KINDU-6266)

`GARAGE_STOCK_SMOKE_WRITE=1 bun run test:smoke:garage-receipt-invoice` (32 kiểm tra, CÓ GHI DB dev/demo; env như `garage-invoice-offset`). Kiểm: nhập kho không khai hóa đơn, tự khớp khi hóa đơn về sau và về trước, khớp một phần và vượt số, lệch giá 4%, chốt và bỏ chốt khi hàng đã xuất một phần, hóa đơn thay thế bù phần đã chốt, hai lệnh khớp song song, hủy phiếu đã khớp; nhóm H: chọn một hóa đơn cho phiếu ba món, nhớ tên, một món lỗi thì hủy hết, một phiếu hai hóa đơn, hai phiếu một hóa đơn, tự khớp cả phiếu. API tắt `GARAGE_INVOICE_ACCRUAL_FROM` thì bỏ qua kiểm 335.

## Smoke gắn sao kê vào phiếu thu chi Garage (2026-12-27, KINDU-6514)

`STATEMENT_LINK_SMOKE_WRITE=1 bun run test:smoke:garage-voucher-statement-link` (34 kiểm tra, CÓ GHI DB dev/demo rồi tự dọn; env như trên). Kiểm: thứ tự gợi ý, tìm theo mã, số tiền, nội dung không cần dấu, biển số viết liền, phân trang, gắn, gỡ, hai phiếu chung một dòng, vượt tiền 400, gắn dòng khác 409, phiếu chi theo đơn mua rút bút toán khi gắn và có lại khi gỡ. Dòng tiền thử tạo bằng một lô import sổ quỹ để hoàn tác qua API. Quyền nguồn (403) do unit test kiểm.

## Smoke chọn khoản nợ và đính kèm sao kê (2026-12-27, KINDU-6519)

- `DEBT_LINES_SMOKE_WRITE=1 bun run test:smoke:garage-voucher-debt-lines` (21 kiểm tra, CÓ GHI DB dev/demo rồi tự dọn): trừ đúng khoản đã chọn, ô Khác có lý do, vượt còn nợ, hủy phiếu thì nợ về như cũ.
- `CASE_OTHER_SMOKE_WRITE=1 bun run test:smoke:garage-voucher-case-other` (24 kiểm tra, CÓ GHI DB dev/demo rồi tự dọn, 2026-12-28): Thu dư, Chi dư cần `acceptOver`, Khác theo phiếu dịch vụ, Giá vốn theo phần chi Khác, phiếu chia nhiều phiếu dịch vụ.
- `COLLECTION_SPLIT_SMOKE_WRITE=1 bun run test:smoke:garage-case-collection-split` (9 kiểm tra, CÓ GHI DB dev/demo rồi tự dọn, 2026-12-28): khách trả dư mà bảo hiểm còn nợ thì danh sách, bộ lọc, tab Tài chính, công nợ theo khách và Excel cùng số.
- `ATTACH_SMOKE_WRITE=1 bun run test:smoke:cashflow-management-attachments` (10 kiểm tra, CÓ GHI DB dev/demo rồi tự dọn): tải 3 tệp, chặn tệp thứ tư, xem, xóa, chặn hoàn tác lô còn tệp.

`CASE_SETTLEMENT_SMOKE_WRITE=1 bun run test:smoke:garage-case-settlement` (20 kiểm tra, CÓ GHI rồi tự dọn, chỉ dev/demo, KINDU-6622, KINDU-6640): thanh toán theo khoản: chạy thử, vượt số, một lệnh ghi đủ, gửi lặp, gỡ sao kê, bổ sung cho phiếu đã có, hủy phiếu; sửa tiền, gỡ, gắn, hủy, lập phiếu bằng route Thu chi; hai lệnh song song chung dòng sao kê; dữ liệu về như cũ. Lần chạy 2026-12-29 trên `erp_demo`: 20/20 PASS.

`DEBT_INVOICES_SMOKE_WRITE=1 node test/smoke/garage-debt-invoices.smoke.mjs` (14 kiểm tra, CÓ GHI rồi tự dọn, chỉ dev/demo, KINDU-6605): cấn hóa đơn theo khoản công nợ garage: tìm, chạy thử, vượt số, gửi lặp, công nợ và số cấn sao kê không đổi, tự gắn hóa đơn, chặn gỡ khỏi phiếu, gỡ cấn. Sổ chỉ thêm dòng nên còn dòng đã đảo. Lần chạy 2026-12-28 trên `erp_demo`: 14/14 PASS.
