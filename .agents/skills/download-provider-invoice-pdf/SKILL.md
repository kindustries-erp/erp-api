---
name: download-provider-invoice-pdf
description: Quy trình chuẩn bóc tách mã tra cứu từ XML, tự động tải tệp PDF gốc từ các cổng Nhà Cung Cấp Hóa Đơn (HILO, MISA, CyberBill, VinFast, EasyInvoice...) và đồng bộ lưu trữ lên S3 RustFS / Cloudflare R2 kèm liên kết erp_attachments.
---

# 📥 Download Provider Invoice PDF & RustFS Ingestion Standard

Skill này cung cấp toàn bộ tri thức, quy trình kỹ thuật và hướng dẫn vận hành để **tự động bóc tách mã tra cứu từ tệp XML hóa đơn điện tử**, kết nối trực tiếp cổng tra cứu của **Nhà Cung Cấp (NCC)** để tải về **bản PDF gốc có chữ ký số điện tử hợp pháp**, và lưu trữ an toàn vào cụm lưu trữ đối tượng **RustFS (S3-compatible) / Cloudflare R2** của ERP.

---

## 1. Nguyên Tắc Cốt Lõi (Mandatory Principles)

1. **Tuyệt đối KHÔNG convert từ XML/HTML sang PDF:**
   - Cơ chế giả lập PDF từ XML/HTML cũ đã bị loại bỏ hoàn toàn khỏi hệ thống vì không có giá trị pháp lý và làm sai lệch biểu mẫu hóa đơn của nhà cung cấp.
   - Chỉ lưu trữ và hiển thị **PDF gốc chuẩn từ cổng nhà cung cấp** (`pdf_source = 'provider_original'`) hoặc file do người dùng upload trực tiếp (`pdf_source = 'manual_upload'`).
2. **Ưu tiên cấu hình môi trường DB & RustFS:**
   - Toàn bộ script và dịch vụ backend đọc cấu hình từ [erp/erp-api/.env](erp/erp-api/.env) (`erp_greenway_production` port `5433`, S3 endpoint `https://s3.liouni.com/`, bucket `erp-greenway-production`).
   - Bỏ qua các file môi trường cục bộ không thuộc tenant đang chọn nếu có xung đột cấu hình.
3. **Quy chuẩn liên kết kép (Unified Attachments & Legacy Compatibility):**
   - File PDF sau khi lưu vào RustFS phải được:
     1. Ghi vào `erp_invoices.pdf_file_key = 'invoices/pdf/{id}.pdf'` và `pdf_source = 'provider_original'`.
     2. Tạo bản ghi chính quy trong `erp_attachments` với tên tệp chuẩn hóa: `{YYYY-MM-DD}_{serialNo}_{invoiceNo}.pdf` (vd: `2026-09-30_C26TSG_119.pdf`), dung lượng thực và `document_type = 'HOA_DON'`.
     3. Tạo bản ghi liên kết trong bảng `erp_invoice_attachments (invoice_id, attachment_id)`.
4. **Khử trùng hiển thị giao diện (Zero-Duplicate UI Guard):**
   - Trong `InvoiceDocumentWorkspace.helper.ts`, nếu `pdfFileKey` trùng với `fileKey` trong `erp_attachments`, hệ thống bắt buộc hợp nhất và ưu tiên lấy bản ghi từ `erp_attachments` (hiển thị đúng 1 dòng với badge `PDF gốc` và dung lượng tệp, tránh double file).

---

## 2. Bản Đồ Nhà Cung Cấp & Cơ Chế Tra Cứu (Provider Matrix)

| Nhà Cung Cấp | Dấu hiệu nhận diện trong XML | Mã tra cứu (Lookup Key) | Cổng tra cứu | Cơ chế tải tự động (Adapter) | Trạng thái tự động |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **HILO (GSM Xanh SM)** | MST bán `0110269067` hoặc thẻ `<TTruong>Hilo-SearchKey</TTruong>` | `Hilo-SearchKey` (chuỗi 26 ký tự) | `https://gsm-einvoice.hilo.com.vn/` | `HiloInvoiceAdapter` | 🟢 **100% Tự động** (không captcha) |
| **MISA (meInvoice)** | `MSTTCGP = 0101243150` hoặc domain `meinvoice.vn` | `TransactionID` (`<DLHDon Id="...">` hoặc `<TTruong>TransactionID</TTruong>`) | `https://www.meinvoice.vn/tra-cuu/` | `MisaInvoiceAdapter` | 🟢 **100% Tự động** (bỏ qua Cloudflare) |
| **CyberBill (CyberLotus)** | `MSTTCGP = 0105232093` / `0108399589` hoặc thẻ `<MaTraCuu>`, `<DLHDon Id="ID-...">` | `MaTraCuu` (bỏ tiền tố `ID-`) | Cụm 1: `https://tracuu.cyberbill.vn`<br>Cụm 2: `https://tracuuhoadon.cyberbill.vn` | `CyberbillInvoiceAdapter` | 🟢 **100% Tự động** (AI Vision Captcha Solver + Auto-Cluster Fallback) |
| **VinFast / Vingroup** | MST bán `0202357718` / `0108926276` / `0108927926` (MSTTCGP `0100684378` là VNPT, không dùng để nhận VinFast) | TTKhac `key` (Fkey SAP); `MaTraCuu` chỉ để hiển thị | `https://e-invoice-tt78.vingroup.net/HomVinNoLogin/SearchByFkey/` | `VinfastInvoiceAdapter` + `DigitCaptchaOcrService` | 🟢 Tải tự động: form Fkey + OCR captcha cục bộ (mục 3.4) |
| **Softdreams EasyInvoice**| `MSTTCGP = 0105987432` hoặc `<Fkey>`, `<PortalLink>` | Fkey | Subdomain theo người bán hoặc `tracuu.easyinvoice.vn` | `EasyInvoiceAdapter` | 🟢 **100% Tự động** (AI Vision Captcha Solver + Tải PDF gốc trực tiếp từ server Softdreams) |
| **Viettel S-Invoice** | `MSTTCGP = 0100109106` | ReservationCode / Mã bí mật | `https://sinvoice.viettel.vn/tracuuhoadon` | `ViettelInvoiceAdapter` | 🟡 XML GDT thường không có mã bí mật |

---

## 3. Chi Tiết Kỹ Thuật Từng Adapter Tự Động

### 3.1. HILO Invoice Adapter (`HiloInvoiceAdapter`)
* **File:** [hilo-invoice.adapter.ts](erp/erp-api/src/erp-invoices-core/services/adapters/hilo-invoice.adapter.ts)
* **Luồng xử lý:**
  1. `GET https://gsm-einvoice.hilo.com.vn/`: Trích xuất session cookie và token ẩn `__RequestVerificationToken`.
  2. `POST https://gsm-einvoice.hilo.com.vn/`: Form `Filter.SearchKey={searchKey}` kèm verification token.
  3. Phân tích HTML response bằng regex tìm hàm gọi template: `ShowInvTemplate('([0-9a-fA-F-]+)'`.
  4. `GET https://gsm-einvoice.hilo.com.vn/Inv/GetPdf?ID={hiloInvId}`: Tải trực tiếp stream nhị phân của tệp PDF.
  5. Kiểm tra tính hợp lệ bằng magic bytes `%PDF` và dung lượng tối thiểu (> 500 bytes).

### 3.2. MISA meInvoice Adapter (`MisaInvoiceAdapter`)
* **File:** [misa-invoice.adapter.ts](erp/erp-api/src/erp-invoices-core/services/adapters/misa-invoice.adapter.ts)
* **Luồng xử lý:**
  1. `GET https://www.meinvoice.vn/tra-cuu/`: Khởi tạo session ASP.NET và lưu trữ các cookie (`_msid`, `TS01c1f2f5`).
  2. `POST https://www.meinvoice.vn/tra-cuu/GetInvoiceDataByTransactionID`:
     * Header bắt buộc: `Content-Type: application/x-www-form-urlencoded; charset=UTF-8`, `X-Requested-With: XMLHttpRequest`.
     * Body: `transactionID={transactionId}` (không gửi raw JSON).
     * Phản hồi: Nhận JSON chứa token phiên dùng 1 lần trong trường `customData` (vd: `WP_05MNG`).
  3. `GET https://www.meinvoice.vn/tra-cuu/DownloadHandler.ashx?Type=pdf&Viewer=1&ext={customData}&Code={transactionId}`:
     * Header: `Accept: application/pdf,text/html,*/*`, `Referer: https://www.meinvoice.vn/tra-cuu/`.
     * Phản hồi: Tệp PDF gốc hoàn chỉnh (~500 KB - 1 MB) có đầy đủ chữ ký điện tử.

### 3.3. CyberBill Adapter (`CyberbillInvoiceAdapter`)
* **File:** [cyberbill-invoice.adapter.ts](erp/erp-api/src/erp-invoices-core/services/adapters/cyberbill-invoice.adapter.ts)
* **Đặc tính kỹ thuật:**
  * **Hỗ trợ Đa Cluster:** Tự động điều hướng giữa **Cluster 1** (`https://bill1app.xcyber.vn`, portal `https://tracuu.cyberbill.vn`) và **Cluster 2** (`https://bill2app.xcyber.vn`, portal `https://tracuuhoadon.cyberbill.vn`).
  * **Tự động chuyển cụm khi `status: 4`:** Nếu Cluster 1 trả về `status: 4` (không tìm thấy trên hệ thống mới, yêu cầu tra cứu trên link dự phòng), adapter tự động chuyển sang Cluster 2 mà không gián đoạn luồng.
  * **Giải Captcha AI Vision:** Gọi [invoice-captcha-solver.service.ts](erp/erp-api/src/erp-invoices-core/services/original-pdf/invoice-captcha-solver.service.ts) qua Gateway 9router (`ag/gemini-3.8-flash` với `stream: false`).
* **Luồng xử lý:**
  1. `POST /api/services/hddt/TraCuuHoaDon/RefreshCaptcha`: Lấy `key` phiên và ảnh JPEG captcha Base64.
  2. Giải captcha ảnh qua AI Vision thành chuỗi 5 chữ số.
  3. `POST /api/services/hddt/TraCuuHoaDon/TraCuu`: Gửi `{ key, captcha, doanhNghiep_MST, maSoBiMat }`.
  4. Lấy `sessionKey` từ kết quả tra cứu (`searchResult.key`).
  5. `POST /api/services/hddt/TraCuuHoaDon/DownloadPdf`: Gửi `{ key: sessionKey, doanhNghiep_MST, maSoBiMat }` -> nhận `fileToken`.
  6. `GET /File/DownloadTempFile?fileType=text/xml&fileToken={fileToken}&fileName={fileName}`: Tải stream nhị phân của tệp PDF gốc.

### 3.4. Đặc Thù Hóa Đơn VinFast & So Sánh Bản In PDF vs invoice.html trong Gói ZIP
* **Cổng tra cứu VinFast (cập nhật 2026-12-18, KINDU-5260):** cổng VNPT white-label `https://e-invoice-tt78.vingroup.net`, tra không cần đăng nhập theo Fkey.
  1. `GET /HomVinNoLogin/SearchByFkey/` lấy cookie phiên và `__RequestVerificationToken`.
  2. `GET /CaptchaVin/Show?t=<ms>`: PNG 80×30, 4 chữ số có nét nhiễu.
  3. `POST /HomVinNoLogin/SearchByFkey` (form): `strTaxCode` = MST người bán (`NBan/MST`), `strInvPattern` = `<KHMSHDon>/001` (ví dụ `1/001`; gửi `1` là không thấy), `strInvSerial` = `KHHDon`, `strInvNo` = `SHDon` (không đệm 0), `strFkey` = TTKhac `key` (ví dụ `SAPFIPSF90823792026K26TAM00073128`), `captch`.
  4. Trang kết quả có link `/BaseVin/downloadPDF?checkCode=<base64>`: GET nguyên chuỗi (không encode) với cùng cookie, nhận `application/pdf`.
  * Sai captcha và không có HĐ trả cùng câu "Không tìm thấy hóa đơn, vui lòng nhập đúng thông tin tra cứu!". Adapter gửi tối đa 3 lần, mỗi lần một phiên và captcha mới; ≥ 2 lần "không tìm thấy" → `not_found`, còn lại → `retryable`. XML thiếu `key` → `manual`. "Request Rejected" (F5) hoặc trang thử thách Cloudflare → `manual`. Trang bình thường cũng nhúng script `__CF$cv$params`/`challenge-platform`: không coi là bị chặn.
  * Đường cũ không dùng được: `/TraCuu/SearchBySalt` (chuyển hướng sang trang lỗi), form salt, `/Captcha/ValidateCaptcha` (500), các `.asmx` (bị chặn), `/InvoiceVin/Index/` (cần đăng nhập). `salt`/`MaTraCuu` trong TTKhac không tra được.
  * Captcha đọc bằng `DigitCaptchaOcrService` (core `original-pdf/captcha-ocr/`): model ddddocr `common_old` (MIT, `assets/ddddocr-common-old.onnx`, 13 MB) chạy bằng `onnxruntime-node`, tiền xử lý giống ddddocr (nền trắng, Lanczos cao 64, xám, CTC, chỉ giữ chữ số). Đo trên 25 ảnh thật: 23 đúng, 2 thiếu một số, không có kết quả đủ 4 số mà sai; OCR thiếu số thì lấy captcha mới (tối đa 3 ảnh mỗi lần gửi). Không gọi NineRouter. Dockerfile stage production xóa binary macOS/Windows của `onnxruntime-node` (294 MB → 71 MB).
  * Các lượt tra VinFast chạy lần lượt trong một tiến trình, cách nhau 1 s. Mỗi HĐ khoảng 2,5–5 s.
* **So sánh UI giữa Bản PDF gốc VinFast (Vingroup/VNPT SAP) và file `invoice.html` trong gói ZIP:**
  * **Bản PDF gốc VinFast (`vinfast_83100.pdf`):**
    * Có **Logo VinFast (chữ V cánh chim màu bạc)** to rõ ở góc trên bên trái.
    * Tiêu đề **song ngữ Anh - Việt** (`HÓA ĐƠN GIÁ TRỊ GIA TĂNG / VAT INVOICE`).
    * Số hóa đơn in **màu ĐỎ ĐẬM** (`00083100`).
    * Có các trường quản trị nội bộ SAP đặc thù: `Số chứng từ trên SAP (Doc. No. in SAP)`, `Phiếu xuất kho số (Delivery No.)`, `VPoint tích lũy`.
    * Nền **trắng trơn**, lề văn bản chuẩn A4 in ấn, viền sạch sẽ.
    * Khung chữ ký số viền đỏ, có dấu tick xanh chìm.
  * **File `invoice.html` trong gói ZIP (ví dụ `K26TAM - 45489`):**
    * Là **template chung của CyberLotus / FastCA** (nhà giải pháp chữ ký số / đóng gói XML độc lập).
    * **Không có logo VinFast** (thay vào đó là placeholder QR code rỗng).
    * Chỉ có tiếng Việt, **không có** số chứng từ SAP, không có phiếu xuất kho, không có điểm VPoint.
    * Nền có **hoa văn chìm hình Trống đồng Đông Sơn màu vàng cam** (`viewinvoice-bg.jpg`) và **viền kép đôi màu nâu đồng**.
    * Bảng hàng hóa chia 10 cột theo mẫu NĐ123 phổ thông, tổng tiền tách 2 bảng ngang song song.
### 3.5. Softdreams EasyInvoice Adapter (`EasyInvoiceAdapter`)
* **File:** [easy-invoice.adapter.ts](erp/erp-api/src/erp-invoices-core/services/adapters/easy-invoice.adapter.ts)
* **Đặc tính kỹ thuật:**
  * **Tải Trực Tiếp Máy Chủ (Zero Local Conversion):** Toàn bộ file PDF được biên dịch và đóng gói trực tiếp từ máy chủ Softdreams, có đầy đủ dòng bản quyền Softdreams ở chân trang, con dấu số và hoa văn trống đồng chính thức, không convert HTML trên máy chủ local.
  * **Giải Captcha AI Vision:** Sử dụng `InvoiceCaptchaSolverService` (9router AI Vision `gemini-3.8-flash`) giải mã ảnh captcha 4 số trong 0.2s.
  * **Hỗ Trợ Đa Portal:** Tự động ưu tiên subdomain riêng của người bán (vd: `0318880490hd.easyinvoice.com.vn`), tự động failover sang cổng tổng `https://tracuu.easyinvoice.vn`.
* **Luồng xử lý:**
  1. `GET ${portalUrl}/Captcha/Show?t=${Date.now()}`: Khởi tạo phiên ASP.NET, bóc tách cookie `ASP.NET_SessionId` và tải ảnh captcha.
  2. Giải captcha ảnh qua AI Vision thành chuỗi 4 chữ số.
  3. `POST ${portalUrl}/Search/Search`: Gửi form `TaxCode`, `FKey`, `Capcha` -> nhận HTML kết quả có chứa `invToken` và cấu trúc phôi hóa đơn (`InvData.str`).
  4. Trích xuất `invToken` và phần nội dung HTML body, mã hóa Base64 UTF-8.
  5. `POST ${portalUrl}/Invoice/DownloadPdfAndFileAttachFromAvailableHtml`: Gửi `{ token, html }` lên máy chủ EasyInvoice để biên dịch file -> nhận `{ fileGuid, fileName }`.
  6. `GET ${portalUrl}/Invoice/Download?fileGuid={fileGuid}&fileName={fileName}`: Tải tệp nén chính thức từ máy chủ EasyInvoice.
  7. Dùng `AdmZip` giải nén file `.pdf` chính thức bên trong (dung lượng ~280 KB) có magic bytes `%PDF`.
  8. Trả về `pdfBuffer` để worker tự động upload lên RustFS S3 và cập nhật DB.

---

## 4. Kiến Trúc Backend Module (`erp-api`)

```mermaid
flowchart TD
    XML[XML File from GDT / S3] --> Detector[InvoiceProviderDetectorService]
    Detector -->|Provider Code + Lookup Code| Facade[InvoiceOriginalPdfFacade]
    Facade --> Registry[ProviderAdapterRegistry]
    Registry -->|HILO / GSM| HiloAdapter[HiloInvoiceAdapter]
    Registry -->|MISA| MisaAdapter[MisaInvoiceAdapter]
    Registry -->|CYBERBILL| CyberbillAdapter[CyberbillInvoiceAdapter]
    Registry -->|VINFAST| VinfastAdapter[VinfastInvoiceAdapter]
    Registry -->|Others| OtherAdapters[...]
    CyberbillAdapter <-->|Vision API| CaptchaSolver[InvoiceCaptchaSolverService]
    HiloAdapter -->|PDF Buffer| Worker[InvoicePdfDownloadWorkerService]
    MisaAdapter -->|PDF Buffer| Worker
    CyberbillAdapter -->|PDF Buffer| Worker
    Worker --> RustFS[(RustFS / R2: invoices/pdf/{id}.pdf)]
    Worker --> AttachmentsDB[(erp_attachments & erp_invoice_attachments)]
    Worker --> InvoicesDB[(erp_invoices: pdf_source = provider_original)]
```

### Các lớp dịch vụ trọng yếu:
* [provider-adapter.interface.ts](erp/erp-api/src/erp-invoices-core/services/adapters/provider-adapter.interface.ts): Định nghĩa contract `IProviderAdapter` (`canHandle`, `downloadOriginalPdf`).
* [provider-adapter.registry.ts](erp/erp-api/src/erp-invoices-core/services/adapters/provider-adapter.registry.ts): Đăng ký và lựa chọn adapter động theo `providerCode`.
* [invoice-captcha-solver.service.ts](erp/erp-api/src/erp-invoices-core/services/original-pdf/invoice-captcha-solver.service.ts): Dịch vụ giải captcha qua 9router AI Vision (`gemini-3.8-flash`).
* [invoice-provider-detector.service.ts](erp/erp-api/src/erp-invoices-core/services/original-pdf/invoice-provider-detector.service.ts): Trích xuất MST TCGP và mã tra cứu từ XML.
* [invoice-pdf-download-worker.service.ts](erp/erp-api/src/erp-invoices-core/services/original-pdf/invoice-pdf-download-worker.service.ts): Xử lý download nền đa luồng (`concurrency = 3`).

### 4.1. Hợp đồng API REST & Frontend Client
* **Backend Controller:** [invoice-original-pdf.controller.ts](erp/erp-api/src/erp-invoices-core/controllers/invoice-original-pdf.controller.ts)
* **Quy chuẩn Global Prefix:** Mọi endpoint NestJS đều nằm dưới `/api/v1/`.
  - `POST /api/v1/erp-invoices/original-pdf/:id/download`: Tải PDF gốc tức thời cho 1 hóa đơn.
  - `GET /api/v1/erp-invoices/original-pdf/:id/lookup-info`: Tra cứu thông tin portal/mã tra cứu.
  - `POST /api/v1/erp-invoices/original-pdf/sync-advanced`: Khởi tạo phiên đồng bộ nâng cao và tải hàng loạt.
  - `GET /api/v1/erp-invoices/original-pdf/sync-status/:syncId`: Lấy tiến độ phiên đồng bộ.
* **Frontend Web Client:** [erpInvoicesCoreApi.ts](erp/erp-web/src/modules/erp-invoices-core/api/erpInvoicesCoreApi.ts)
  - `const BASE = "/api/v1/erp-invoices";`
  - Bắt buộc gọi qua `${BASE}/original-pdf/...` để đảm bảo đầy đủ tiền tố `/api/v1`. Tuyệt đối không gọi trực tiếp `/erp-invoices/original-pdf/...`.

---

## 5. Kịch Bản Tải Hàng Loạt Qua CLI Script (Executable Runner)

Script thực thi chính thức được đặt tại:
👉 [scripts/download-provider-pdf.ts](erp/erp-api/.agents/skills/download-provider-invoice-pdf/scripts/download-provider-pdf.ts)

### Cách chạy:

1. **Chạy thử nghiệm (Dry-run không ghi dữ liệu):**
   ```bash
   bun .agents/skills/download-provider-invoice-pdf/scripts/download-provider-pdf.ts --month 2026-10 --dry-run
   ```

2. **Tải PDF cho một hóa đơn cụ thể theo ID:**
   ```bash
   bun .agents/skills/download-provider-invoice-pdf/scripts/download-provider-pdf.ts --id <invoice-uuid>
   ```

3. **Tải hàng loạt theo nhà cung cấp (MISA, HILO, hoặc CYBERBILL):**
   ```bash
   # Chỉ tải hóa đơn của CyberBill trong tháng 10:
   bun .agents/skills/download-provider-invoice-pdf/scripts/download-provider-pdf.ts --month 2026-10 --provider cyberbill

   # Chỉ tải hóa đơn của MISA trong tháng 10:
   bun .agents/skills/download-provider-invoice-pdf/scripts/download-provider-pdf.ts --month 2026-10 --provider misa

   # Chỉ tải hóa đơn của HILO / GSM trong tháng 10:
   bun .agents/skills/download-provider-invoice-pdf/scripts/download-provider-pdf.ts --month 2026-10 --provider hilo
   ```

4. **Tải tất cả các nhà cung cấp hỗ trợ tự động (giới hạn 50 hóa đơn):**
   ```bash
   bun .agents/skills/download-provider-invoice-pdf/scripts/download-provider-pdf.ts --month 2026-10 --limit 50
   ```

---

## 6. Kiểm Thử & Đảm Bảo Chất Lượng (Quality Gate)

Trước khi commit code hoặc kết thúc phiên làm việc:
1. **Kiểm tra Unit Test của các Adapter:**
   ```bash
   bunx jest src/erp-invoices-core/services/adapters/
   ```
   *Yêu cầu:* 100% tests PASS (Hilo, Misa, Cyberbill, Vinfast, Viettel, EasyInvoice).
2. **Kiểm tra TypeScript Backend & Frontend:**
   ```bash
   cd erp/erp-api && bunx tsc --noEmit
   cd erp/erp-web && bunx tsc --noEmit
   ```
   *Yêu cầu:* 0 lỗi type errors.
3. **Kiểm tra tính toàn vẹn file PDF tải về:**
   - Magic bytes bắt đầu bằng `%PDF-1.4`.
   - Dung lượng > 50 KB.
   - Thử trích xuất văn bản bằng `pdftotext file.pdf -` có chứa số hóa đơn và mã CQT tương ứng.

---

## 7. V2: core adapter, phân loại lỗi và tải bù (cập nhật 2026-12-18)

- Adapter, registry, detector và captcha solver nằm ở core `src/v2/core/engines/einvoice-gdt/original-pdf/` (`OriginalPdfProvidersModule`); `src/erp-invoices-core/services/adapters/` chỉ còn re-export. Luồng tải V2: `OriginalPdfFetcher` + `EinvoiceOriginalPdfService` (module `einvoice-sync-finance`), ghi bảng `finance_invoices` rồi mirror sang `erp_invoices`.
- `DownloadPdfResult.failKind` (`retryable` | `manual` | `not_found`). Adapter nên trả rõ: WAF/Cloudflare/cần phiên/captcha → `manual`, cổng trả 200 mà không có HĐ → `not_found`, HTTP lỗi/timeout → `retryable`. Không trả thì `classifyPdfFailure` suy từ thông điệp lỗi.
- `fetchWithRetry` (core): thử lại 2 lần khi lỗi mạng, 429 hoặc 5xx, nghỉ 1 s rồi 3 s, timeout 15 s mỗi lần.
- HILO: bỏ `/` cuối base URL (`…vn//` trả 404 và trước đây bị báo nhầm "không tìm thấy"), gửi đủ cookie từ `Set-Cookie` cho cả bước tìm và `GetPdf`.
- Detector: MST TCGP `0100684378` là VNPT, trừ khi người bán thuộc Vingroup (`0202357718`, `0108926276`, `0108927926`, đọc từ tham số hoặc `NBan/MST` trong XML) thì là VINFAST. Nhánh VinFast trả `lookupCode` = `MaTraCuu`, `extraInfo.fkey` = TTKhac `key`, `lookupUrl` = trang SearchByFkey.
- `OriginalPdfFetcher` dò lại NCC (`needsLookupDetection` / `mergeDetectedLookup` trong `original-pdf.helper.ts`) khi NCC đã lưu trống hoặc `OTHER`, thiếu mã tra cứu, hoặc `lookup_url` là link VinFast cũ `/TraCuu/SearchBySalt`; không có XML thì dò theo MST người bán (`detectFromMetadata`). `lookup-info` cũng bỏ link cũ.
- VinFast: tải tự động theo mục 3.4. Smoke: `test/smoke/einvoice-original-pdf-vinfast.smoke.mjs` (skill `erp-e2e-api-smoke`).
- Không có adapter cho BKAV (Google reCAPTCHA), Thái Sơn `*.einvoice.com.vn` (captcha ảnh), VNPT (captcha): HĐ của các NCC này thành `manual`, người dùng mở cổng tra cứu và tải tay. Không viết thêm cách vượt captcha/WAF.
- Tải bù tự động: job `einvoice-original-pdf-backfill` (xem skill module `einvoice-sync-finance` mục 3b). Chỉ thử lại HĐ `retryable` tối đa 3 lần, cách nhau ít nhất 6 giờ.
- Test: `bunx jest src/v2/core/engines/einvoice-gdt/original-pdf src/v2/modules/einvoice-sync-finance`.
