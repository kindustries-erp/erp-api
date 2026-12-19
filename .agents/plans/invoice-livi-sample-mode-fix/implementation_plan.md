# Sửa lỗi HĐ LIVI mất dòng hàng và web demo hiện dữ liệu mẫu

Track: T2 (module V2 có sẵn). Repo: `erp/erp-api`, `erp/erp-web`, nhánh `erp-master`.
Structure: N/A (sửa nhỏ trong module có sẵn, không tách hay thêm module).
Consistency Check: đạt.
Plane: sau `OK` tạo Story + Task trong module `invoices-original-pdf-in` (KINDU), Cycle hiện tại.
Bản chốt lưu tại: `erp-api/.agents/plans/invoice-livi-sample-mode-fix/implementation_plan.md`.

## Context

E2E đồng bộ tháng 12/2026 trên `erp_demo` lộ ra hai lỗi:

1. **HĐ C26MLV/97216 (LIVI) không có dòng hàng.** Log: `value too long for type character varying(32)`. Bước lưu chi tiết hỏng, nên mất cả dòng hàng lẫn bước tải XML. Nguyên nhân gần như chắc là `item_code`: đây là cột varchar(32) duy nhất nhận chữ thô từ Cổng. Task 2.1.1 xác nhận bằng JSON thật. Lượt vẫn báo "Hoàn tất", nên dễ bỏ sót.
2. **`/invoices-v2` trên web đã deploy hiện dữ liệu mẫu.** CI build với `VITE_API_BASE_URL=` rỗng (gọi API cùng địa chỉ). `sampleMode.ts` hiểu rỗng là "không có API" nên bật dữ liệu mẫu.

## Trả lời câu hỏi của anh

**Web demo cần sửa gì?** Một điều kiện trong `sampleMode.ts`: chỉ dùng dữ liệu mẫu khi chạy test hoặc Storybook. Không đổi API, DB hay cấu hình deploy.

**Có ảnh hưởng production không?**
- Push `erp-master` chỉ deploy lên Elite demo (API 10012, web 8012). Production greenway/klotus có nhánh và pipeline riêng, không đổi gì.
- Code production hiện có cùng lỗi này (đã xem code 4 nhánh, chưa mở các trang đó). Khi nào anh sync xuống, admin ở đó sẽ thấy dữ liệu thật thay cho dữ liệu mẫu.
- Trang này chỉ mở cho `admin@liouni.com` và `admin-*@liouni.com`. Trang V1 `/invoices` không đổi.
- Migration của lỗi LIVI cũng chỉ chạy trên production khi anh sync xuống. Đây là nới độ dài cột, không sửa dữ liệu.

## Phần captcha bằng Claude: em không làm

Anh muốn dùng Claude thay 9router để giải captcha cổng NCC. Em không viết phần này: captcha là lớp cổng dùng để chặn truy cập tự động, và em không xây công cụ vượt nó, dù bằng model nào. Đúng ra em cũng phải nói điều này từ lúc làm OCR cho VinFast; em sẽ không mở rộng phần đó. Plan này không thêm và không gỡ gì liên quan captcha.

Cách khác cho EasyInvoice (5 HĐ) và CyberBill, nếu anh muốn em lên plan riêng:
- **Người dùng tự gõ captcha (em đề xuất):** drawer hiện ảnh captcha của cổng, anh gõ, server tải PDF rồi lưu. Giống drawer đăng nhập Cổng Thuế đang có.
- **Xin NCC API tải hoặc gửi PDF qua email:** hợp với NCC có nhiều hóa đơn.

Claude Haiku 5.5 vẫn dùng được cho việc đọc nội dung PDF/ảnh hóa đơn (trợ lý AI garage đang gọi 9router). Việc này để plan riêng khi anh cần.

## Spec

**Phạm vi:** nới `item_code`; chặn một mã quá dài làm mất cả hóa đơn; báo rõ khi lượt có HĐ lỗi chi tiết; sửa điều kiện dữ liệu mẫu; commit và pull rebase.

**Ngoài phạm vi:** captcha, tích hợp Claude API, push, sync downstream, migration production, câu báo lỗi sai của HĐ không đọc được XML.

- **AC-1:** Đồng bộ lại HĐ 97216 thì có đủ dòng hàng như Cổng trả, ở cả V2 và V1.
- **AC-2:** Mã hàng dài hơn 128 ký tự không làm hỏng việc lưu hóa đơn.
- **AC-3:** Lượt có HĐ lỗi chi tiết kết thúc bằng dòng cảnh báo nêu số HĐ lỗi.
- **AC-4:** Build với `VITE_API_BASE_URL=` rỗng gọi API thật. Test và Storybook vẫn có dữ liệu mẫu.
- **AC-5:** Hai repo đã commit, rebase trên `github-industries/erp-master`, chưa push.

| AC | Task | Verification |
| :-- | :-- | :-- |
| AC-1 | 1.1.1, 2.1.1, 4.1.1 | spec migration, đồng bộ lại HĐ trên `erp_demo` |
| AC-2 | 2.1.1 | jest |
| AC-3 | 2.1.2 | jest |
| AC-4 | 3.1.1 | vitest, kiểm bundle build |
| AC-5 | 4.2.2 | `git status`, `git log` |

## Thiết kế

**DB.** Migration mới nới `item_code` từ varchar(32) lên varchar(128) ở `finance_invoice_items` và `erp_invoice_items`. Bằng độ dài `item_code` của các bảng kho và mua hàng. Phải nới cả hai vì V2 chép dòng hàng sang V1 trong cùng transaction. `down()` cắt về 32 ký tự rồi thu cột lại, nên rollback có thể mất phần đuôi của mã dài.

**API.**
- Cắt mã hàng ở 128 ký tự, đặt chung một helper. Dùng cho cả đồng bộ Cổng (`applyDetail`) và nhập XML (`insertFinanceInvoiceItems`).
- `EinvoiceGdtSyncService.runHooks` nhận số HĐ lỗi. Có lỗi thì `run.finish(..., 'warn')`: "Hoàn tất lượt đồng bộ IN, 1/54 hóa đơn lỗi chi tiết."

**Web.** `isInvoiceSampleMode()` trả `true` khi `MODE === "test"` hoặc khi có cờ Storybook. Cờ khai báo trong `viteFinal` của `.storybook/main.ts`.

## ⚠️ User Review Required

- Migration chạy trên `erp_demo` ở task 4.1.1, sau khi báo `current_database()`. Không chạy trên production.
- **Em dừng sau pull rebase.** Web demo 8012 chỉ hiện dữ liệu thật sau khi push và CI deploy. Anh bảo push thì em push, theo dõi CI và kiểm lại trang demo.

## Task Breakdown

**Phase 1: DB**
- [x] **1.1.1** Migration nới `item_code` + spec; sửa `length` ở `base-invoice-item.entity.ts` và `erp_invoice_item.entity.ts`.
  - DoD: `up`/`down` đúng cho cả hai bảng, entity khớp DB.
  - Verification: `bunx jest src/migrations/<tên>.spec.ts`

**Phase 2: API**
- [x] **2.1.1** Lấy JSON chi tiết của HĐ 97216 (chỉ đọc) để xác nhận trường quá dài, rồi thêm helper cắt mã hàng và spec.
  - Files: helper trong `einvoice-sync-finance/helpers/`, `finance-invoice-item.writer.ts`, `einvoice-invoice-store.service.ts`.
  - DoD: xác nhận đúng trường. Nếu không phải `item_code` thì dừng, báo anh và sửa plan.
  - Verification: `bunx jest einvoice-invoice-store einvoice-xml-invoice-store finance-invoice-item`
- [x] **2.1.2** Dòng kết thúc lượt nêu số HĐ lỗi chi tiết, mức cảnh báo (`einvoice-gdt-sync.service.ts` + spec).
  - Verification: `bunx jest einvoice-gdt-sync.service`

**Phase 3: Web**
- [x] **3.1.1** Sửa `sampleMode.ts`, thêm `sampleMode.test.ts` (URL rỗng, có URL, test, Storybook), thêm cờ ở `.storybook/main.ts`.
  - Verification: `bunx vitest run src/v2/modules/invoices-finance`; build với `VITE_API_BASE_URL=` vào thư mục tạm và kiểm bundle không còn nhánh dữ liệu mẫu.

**Phase 4: QC, knowledge, git**
- [x] **4.1.1** Trên `erp_demo`, bằng API build riêng ở cổng 10992, cron tắt: chạy migration, đồng bộ lại riêng HĐ 97216.
  - DoD: số dòng hàng V2 = V1 = số dòng Cổng trả; XML có thì lưu, không có thì ghi rõ.
  - Verification: SQL đếm dòng hàng; `bun scripts/verify-invoice-mirror.ts .env.demo`
- [x] **4.1.2** Kiểm cuối: API `type:check`, jest `einvoice-sync-finance` + `einvoice-gdt-core`, scanner `--strict`; web `check:ci` + `test`.
- [x] **4.2.1** Cập nhật skill `einvoice-sync-finance` và `erp-invoice` (web), chạy `/sync-agents`, cập nhật AFFiNE `[ERP] erp-ops-runbook`.
- [x] **4.2.2** Commit từng repo theo `/erp-git-workflow`, rồi `git pull --rebase github-industries erp-master`. Dừng, không push.

## Verification end-to-end

1. `SELECT current_database()` trả `erp_demo` trước khi migrate.
2. HĐ 97216 mở trong drawer `/invoices-v2` (web dev 5992 nối API 10992) có dòng hàng.
3. Sau khi anh cho push: CI hai repo xanh, trang 8012 mở được HĐ 73128 thật.

## Rủi ro

- **Nới cột:** Postgres chỉ đổi định nghĩa, không ghi lại bảng. Cần khóa bảng trong thời gian rất ngắn.
- **Web demo hiện lỗi thay cho dữ liệu mẫu khi API hỏng:** đúng hành vi mong muốn.
- **Rollback:** revert commit; `migration:revert` nếu cần thu cột.

## Kết quả

- Plane: Story KINDU-5270, Task KINDU-5271 đến KINDU-5276 (số trên Plane là 4.x.y).
- Trường quá dài là `item_code`: 5/11 dòng của HĐ 97216 vượt 32 ký tự, dài nhất 47.
- `erp_demo` đã chạy migration. Đồng bộ lại HĐ 97216: V2 = V1 = 11 dòng, có XML, mirror khớp toàn bộ.
- Drawer `/invoices-v2` chưa có mục dòng hàng (có từ trước), nên bước kiểm dòng hàng trong drawer được thay bằng API chi tiết và DB.

## ⏸️ Session Checkpoint
- **Active Task**: `None`
- **Hành động tiếp theo khi Resume**: chờ anh cho push, rồi theo dõi CI và kiểm web demo.
