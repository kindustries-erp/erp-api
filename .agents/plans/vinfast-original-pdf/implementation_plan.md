# Sửa adapter PDF gốc VinFast: tra theo Fkey + OCR captcha cục bộ

Track: T1 (chỉ API). Repo `erp/erp-api`, branch `erp-master`.
Plane: Story KINDU-5260 (module `invoices-original-pdf-in`, cycle 15/12–19/12), task KINDU-5261 → 5268.
Nối tiếp: KINDU-5213 (`.agents/plans/invoice-original-pdf-in-v2/`).

## Context

- 551 HĐ VinFast mua vào trên `erp_demo` chưa có PDF gốc (0108926276: 494, 0202357718: 57). Adapter cũ gọi `/TraCuu/SearchBySalt` (đường đã bỏ, chuyển sang trang lỗi bị hiểu nhầm là WAF), dùng salt và mẫu số `1`, và giải captcha qua NineRouter (đang hỏng credential).
- Spike chỉ đọc chứng minh tải được bằng form `HomVinNoLogin/SearchByFkey` với Fkey = TTKhac `key`, mẫu số `<KHMSHDon>/001`, link `/BaseVin/downloadPDF?checkCode=` thô.
- Captcha 4 chữ số đọc được bằng model ddddocr `common_old` (MIT) chạy cục bộ.

**Anh đã chốt:** commit model vào repo; commit phần KINDU-5213 trước rồi làm. Không dùng taihoadon.online (ToS cấm bot), không dùng PDF của cổng thuế.

## Thiết kế

- Core `src/v2/core/einvoice-gdt-core/original-pdf/captcha-ocr/`: `DigitCaptchaOcrService` (nạp model lần đầu, `onnxruntime-node`), `captcha-image.helper.ts` (giải PNG bằng `pngjs`, nền trắng, Lanczos cao 64 theo Pillow, xám, giải CTC chỉ giữ chữ số), model `assets/ddddocr-common-old.onnx` + `NOTICE.md`.
- `nest-cli.json` thêm asset `**/*.onnx`, loại `__fixtures__` khỏi asset PNG.
- `VinfastInvoiceAdapter` viết lại + `vinfast-lookup.helper.ts`: đọc trường form từ XML; tối đa 3 lần gửi (mỗi lần phiên + captcha mới, OCR thiếu số thì lấy ảnh khác, tối đa 3 ảnh); ≥ 2 lần "không tìm thấy" → `not_found`, OCR hỏng/lỗi mạng → `retryable`, thiếu Fkey/bị chặn → `manual`; các lượt VinFast chạy lần lượt cách 1 s.
- Detector: `VINGROUP_TAX_CODES` = `0202357718`, `0108926276`, `0108927926` (bỏ `0100684378` là MST VNPT), đọc MST người bán từ `NBan` khi thiếu; trả `lookupCode` = MaTraCuu, `extraInfo.fkey`, link SearchByFkey (cả `detectFromMetadata`).
- Fetcher/service (phát sinh khi smoke): dò lại NCC khi NCC lưu trống/`OTHER`, thiếu mã tra cứu hoặc link VinFast cũ; không có XML thì dò theo MST; `lookup-info` bỏ link cũ.

## Task Breakdown

**Phase 2: API**
- [x] 2.1.1 Spike onnxruntime trong Bun (KINDU-5261). `onnxruntime-web` không chạy trong Jest (import động glue WASM) → dùng `onnxruntime-node` (binary CPU có sẵn, không cần postinstall). Kết quả trùng Python: 23/25, 0 kết quả 4 số sai.
- [x] 2.1.2 `DigitCaptchaOcrService` + spec với 5 ảnh mẫu (KINDU-5262).
- [x] 2.1.3 Model vào repo và `dist`, thêm `onnxruntime-node`, `pngjs`, `@types/pngjs` (KINDU-5263).
- [x] 2.2.1 Viết lại adapter + spec mock fetch/OCR (KINDU-5264).
- [x] 2.2.2 Detector + đăng ký OCR vào `OriginalPdfProvidersModule` + barrel (KINDU-5265).

**Phase 4: QC và knowledge**
- [x] 4.1.1 Smoke `test/smoke/einvoice-original-pdf-vinfast.smoke.mjs` trên `erp_demo` (KINDU-5266): ALL PASS, 4/4 HĐ có XML tải được PDF gốc.
- [x] 4.1.2 Kiểm cuối (KINDU-5267): `check:ci` PASS; jest `src/v2/core/einvoice-gdt-core src/v2/modules/einvoice-sync-finance` 60 suite / 379 test PASS; scanner `--strict` exit 0; trong `oven/bun:1`: `bun install --frozen-lockfile --production` + OCR 23/25.
- [x] 4.2.1 Knowledge-sync (KINDU-5268): skill `download-provider-invoice-pdf`, module `einvoice-sync-finance`, `erp-e2e-api-smoke`; `/sync-agents`; AFFiNE `[ERP] erp-ops-runbook`.

## Rủi ro

- Cổng đổi form/link: spec bằng fixture; lỗi thành `retryable`/`manual`, không làm hỏng lượt.
- `onnxruntime-node` có binary 6 nền tảng (294 MB). Dockerfile stage production xóa `bin/napi-v*/{darwin,win32}`, còn 71 MB; đã kiểm OCR trong `oven/bun:1` sau khi xóa: 23/25.
- Bucket demo thiếu XML phần lớn HĐ VinFast: các HĐ đó vẫn `manual` cho tới khi có XML.

## ⏸️ Session Checkpoint
- **Active Task**: `None` (đã xong, chưa commit).
- **Tiến độ chi tiết**: Phase 2 và 4 xong.
- **Hành động tiếp theo khi Resume**: đã commit local; push khi anh yêu cầu.
