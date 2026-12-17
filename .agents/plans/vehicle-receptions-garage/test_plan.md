# Test plan: Tiếp nhận xe garage (cấu hình, nhập phiếu, ảnh chứng minh)

Người chạy: agent Sonnet. Chạy tuần tự từng nhóm, ghi PASS/FAIL kèm bằng chứng (ảnh chụp hoặc output). Không sửa code; lỗi thì ghi lại và báo.

## 0. Chuẩn bị (bắt buộc, làm trước)

1. Đọc `PORT` trong `erp-api/.env` (nếu không có dòng `PORT=` thì xem `erp-api/test/smoke/e2e-ports.mjs`). Đặt `E2E_API_URL=http://localhost:<PORT>`. Web đi kèm: API 10001→5171, 10002→5172, 10003→5173.
2. Dừng tiến trình đang nghe `PORT` nếu đúng là repo này, chạy lại `bun run start:dev` (erp-api) để có code mới nhất. Web chạy `bun run dev` trong `erp-web`.
3. Xác nhận DB: chạy `SELECT current_database();` (script `pg` với `SET default_transaction_read_only = on` nếu chỉ đọc) và ghi tên DB vào báo cáo. **Không chạy trên DB production.**
4. Đăng nhập bằng `ai-test-admin@example.com`, mật khẩu lấy từ dòng `E2E_PASSWORD=` trong `erp-api/.env`. Không in mật khẩu, không ghi vào repo, không dùng tài khoản admin thật.
5. Công cụ UI: Playwright (`playwright-core` trong `erp-web/node_modules`) với Chrome hệ thống (`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`). Chrome DevTools MCP có thể bị khóa profile.
6. Lưu script tạm và ảnh chụp trong scratchpad, không đặt file `.ts` ở root repo. Dọn dữ liệu test bằng xóa mềm (phiếu nháp) cuối buổi.
7. Tạo 3 file ảnh test nhỏ (jpg/png, dưới 1 MB) và 1 file không phải ảnh (`.txt`) trong thư mục scratchpad để upload.

## 1. Test tự động có sẵn (chạy trước, phải xanh)

| Lệnh | Thư mục | Kỳ vọng |
|---|---|---|
| `bunx vitest --run src/v2/core/vehicle-receptions src/v2/modules/vehicle-receptions-garage src/v2/modules/cases-garage` | erp-web | 66 file / 270 test đạt |
| `bunx tsc --noEmit -p .` | erp-web | không lỗi |
| `bunx eslint --max-warnings=0 src/v2/core/vehicle-receptions src/v2/modules/vehicle-receptions-garage` | erp-web | 0 cảnh báo |
| `bunx jest --forceExit vehicle-receptions vehicle-check-templates` | erp-api | đạt |
| `bun run type:check` | erp-api | không lỗi |

## 2. Cấu hình tiếp nhận (`/vehicle-check-settings`, menu Thiết lập chung)

Trang này là cấu hình khối, hạng mục kiểm tra và góc chụp ảnh. Mục menu chỉ hiện với `admin@liouni.com`; với tài khoản test vào thẳng URL.

| # | Bước | Kỳ vọng |
|---|---|---|
| C1 | Mở `/vehicle-check-settings` | Thấy danh sách khối (Kiểm tra nội thất, Đèn cảnh báo, Vật dụng trong xe, Phần bên trái/phải, Khoang máy...) và các hạng mục con |
| C2 | Bấm "Thêm khối", nhập tên + kiểu kết quả (OK/NG, Có/Không, Đánh dấu), lưu | Khối mới xuất hiện cuối danh sách, có toast thành công |
| C3 | Thêm hạng mục vào khối vừa tạo | Hạng mục hiện đúng dưới khối, mã tự sinh hoặc nhập được |
| C4 | Sửa tên khối và tên hạng mục (nút bút chì) | Tên mới hiển thị sau khi lưu và sau khi tải lại trang |
| C5 | Dùng mũi tên lên/xuống đổi thứ tự hạng mục và khối | Thứ tự đổi ngay, giữ sau khi tải lại; mũi tên đầu/cuối bị vô hiệu |
| C6 | Tắt/xóa hạng mục (xóa mềm, có hộp xác nhận) | Có modal xác nhận; hạng mục biến khỏi form tiếp nhận mới nhưng phiếu cũ vẫn giữ kết quả đã nhập |
| C7 | Cấu hình góc chụp ảnh (nếu có phần "góc ảnh"): sửa tên, bật/tắt bắt buộc | Thay đổi phản ánh ở form tiếp nhận (mục 3, P3) |
| C8 | Tài khoản không có quyền sửa (nếu có role phù hợp) | Không thấy nút Thêm/Sửa; API trả 403 khi gọi thẳng |
| C9 | Đổi sang English | Mọi nhãn trang có bản dịch, không lộ key thô |

Sau mục này: tạo phiếu mới (mục 3) và xác nhận khối/hạng mục vừa thêm/sửa xuất hiện trong form.

## 3. Nhập phiếu tiếp nhận (`/garage-cases-v2?tab=receptions`)

Tab "Tiếp nhận xe" đứng trước "Phiếu dịch vụ". Nút "Thêm phiếu tiếp nhận" mở drawer một trang (không tab).

### 3.1 Thông tin và validate

| # | Bước | Kỳ vọng |
|---|---|---|
| T1 | Mở drawer mới | Thứ tự trường: Khách hàng, Điện thoại, Biển số, Kiểu xe, Hiệu xe, Dòng xe, Số km, Nhiên liệu. Không có ô Mã KH |
| T2 | Bấm Lưu khi trống | Cảnh báo "Nhập đủ tên khách hàng và biển số", không tạo phiếu |
| T3 | Nhập khách + biển số, đổi Kiểu xe (Sedan / Hatchback / Minivan) | Checklist và góc ảnh đổi theo kiểu xe; nhập dở không mất khi đổi kiểu |
| T4 | Chọn nhiên liệu E, 1/4, 1/2, 3/4, F | Chỉ một mức được chọn, bấm lại đổi được |
| T5 | Bấm "Tất cả OK" trên khối nội thất | Mọi hạng mục khối đó thành OK; chip "Kiểm tra x/y" tăng đúng |
| T6 | Đặt vài hạng mục NG | Chip hiện badge "NG n" đỏ; hạng mục NG cho phép thêm ảnh |
| T7 | Khối "Đèn cảnh báo": bấm vài đèn | Chip đổi trạng thái đã đánh dấu |
| T8 | Chip điều hướng Thông tin / Kiểm tra / Ảnh | Cuộn đúng tới phần, không bị che tiêu đề |

### 3.2 Lưu và vòng đời

| # | Bước | Kỳ vọng |
|---|---|---|
| L1 | Lưu phiếu mới (kèm checklist + ảnh) | Phiếu tạo với mã `TN-<yyyyMMdd>-NNN`, drawer chuyển sang phiếu vừa tạo, trạng thái Nháp, ảnh và kết quả còn nguyên |
| L2 | Đóng, mở lại phiếu nháp | Vẫn nhập một trang, sửa trực tiếp được, lưu lại thành công |
| L3 | Quyền sửa (`UPDATE`) có nút "Lưu & Nhận xe" | Lưu xong mở hộp xác nhận nhận xe |
| L4 | Nhận xe khi **thiếu** ảnh góc bắt buộc | Chặn, báo "Thiếu ảnh góc bắt buộc: <tên>" |
| L5 | Bổ sung đủ ảnh bắt buộc rồi Nhận xe | Trạng thái "Đã nhận xe"; kết quả kiểm tra và ảnh lúc nhận bị khóa ("Lần kiểm này đã khóa") |
| L6 | Phiếu đã nhận xe | Drawer có 2 tab: "Phiếu tiếp nhận" và "Kiểm tra lúc giao"; sang tab giao nhập kết quả, "Lưu kết quả kiểm tra" chỉ lưu phần sửa được |
| L7 | Giao xe | Trạng thái "Đã giao"; mọi phần chỉ xem |
| L8 | Hủy phiếu / xóa nháp | Có modal xác nhận; xóa là xóa mềm (`isDeleted`), phiếu biến khỏi danh sách; phiếu đã nhận chỉ hủy được kèm lý do |

## 4. Ảnh chứng minh (trọng tâm)

Ghi chú kỹ thuật: ô chọn ảnh là `input[type=file]` ẩn; dùng `setInputFiles` thay vì bấm hộp thoại hệ thống. Ảnh được nén ở client (`compressImage`) trước khi upload.

| # | Bước | Kỳ vọng |
|---|---|---|
| P1 | Phiếu **mới**: thêm ảnh vào từng góc (trước/sau/trái/phải/trên...) bằng ô "chụp" | Ảnh hiện thumbnail ngay (xếp lưới), chip "Ảnh n" tăng; chưa upload lên server cho tới khi Lưu |
| P2 | Lưu phiếu mới | Ảnh upload theo đúng góc; tải lại phiếu vẫn thấy ảnh đúng góc (thumbnail tải qua URL có chữ ký, không 404) |
| P3 | Góc ảnh bắt buộc | Có dấu bắt buộc; thiếu thì Nhận xe bị chặn (L4) |
| P4 | Thêm nhiều ảnh cho cùng một góc | Giữ đủ số ảnh, thứ tự ổn định |
| P5 | Xóa một ảnh (phiếu nháp) | Có xác nhận nếu là ảnh đã lưu; ảnh biến, chip giảm |
| P6 | Hạng mục NG → "Thêm ảnh" cho hạng mục | Ảnh gắn đúng hạng mục (checkId), hiện kèm hạng mục khi mở lại phiếu |
| P7 | Upload file không phải ảnh (`.txt`) | Bị từ chối, có thông báo lỗi rõ ràng, không treo UI |
| P8 | Upload ảnh lớn (> 10 MB nếu có) | Được nén hoặc báo vượt giới hạn, không lỗi 500 |
| P9 | Phiếu đã nhận xe: ảnh lúc nhận | Không thêm/xóa được nữa; tab/nhóm ảnh lúc giao (`photoStage`) thêm được ảnh lúc giao |
| P10 | Mất mạng / API lỗi khi upload một ảnh | Phiếu vẫn tạo; có toast lỗi; ảnh lỗi không làm mất ảnh khác |
| P11 | Bảo mật: lấy URL ảnh của phiếu A, mở bằng tài khoản không có quyền READ | Bị từ chối (401/403), không xem được |
| P12 | In/PDF (mục 5) | Ảnh xuất hiện đúng góc ở trang ảnh |

## 5. In / xuất PDF

| # | Bước | Kỳ vọng |
|---|---|---|
| R1 | Biểu tượng máy in ở dòng trong danh sách | In ngay không cần mở drawer; hộp thoại in của trình duyệt mở (có "Lưu dưới dạng PDF") |
| R2 | Menu Thao tác → "In / Xuất PDF" trong drawer | Cùng kết quả |
| R3 | Xem PDF | Trang 1: đầu phiếu + checklist theo mẫu Excel, ✓ đúng cột OK/NG/N/A; Đèn cảnh báo chỉ icon + ô tick; thước nhiên liệu E–F tô đúng mức; hình xe theo kiểu xe |
| R4 | Phiếu đã có kết quả giao | Thêm trang "Kiểm tra lúc giao" |
| R5 | Phiếu có ảnh | Có trang "Hình ảnh tình trạng xe" với ảnh đúng góc |
| R6 | Phiếu không có ảnh | Không có trang ảnh trống |

## 6. API smoke (nếu muốn chạy riêng API)

Chưa có file `test/smoke/vehicle-receptions-garage.smoke.mjs`; tạo theo mẫu `cases-garage-v2.smoke.mjs`, đọc `E2E_API_URL`, `E2E_PASSWORD` từ env. Các ca tối thiểu:

1. Đăng nhập, `GET /api/v2/vehicle-receptions-garage` trả `{ items, pagination }`.
2. `POST` tạo phiếu thiếu `customerName`/`licensePlate` → 400.
3. `POST` tạo phiếu hợp lệ → 201, `status=DRAFT`.
4. `PUT` checks lưu kết quả; đọc lại đúng.
5. Upload ảnh sai MIME → 4xx; ảnh hợp lệ → 201; lấy được URL đọc.
6. `POST receive` khi thiếu góc bắt buộc → 4xx; đủ góc → 200.
7. Sửa checks/ảnh lúc nhận sau khi đã nhận → 4xx (khóa).
8. Tài khoản không quyền → 403 trên ghi.
9. Xóa nháp là xóa mềm: bản ghi còn trong DB với `is_deleted = true`.
10. Dọn dữ liệu test.

## 7. Báo cáo kết quả

Bảng theo mã ca (C1…, T1…, L1…, P1…, R1…): PASS / FAIL / BỎ QUA (kèm lý do), đường dẫn ảnh chụp (đường dẫn tuyệt đối trong scratchpad), DB đã dùng, scope test đã chạy, lỗi tìm thấy kèm bước tái hiện. Không commit, không push, không commit file env.
