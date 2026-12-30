---
name: einvoice-drafts-finance
description: Module v2 hóa đơn nháp Viettel SInvoice dùng chung (api/v2/einvoice-drafts-finance) - bảng einvoice_drafts_finance theo loại chứng từ + ID, nhập tay và phiếu garage, cập nhật nháp, nối hóa đơn đã phát hành. Lõi ở src/v2/core/engines/sinvoice.
---

# Module Backend: Hóa đơn nháp dùng chung (`einvoice-drafts-finance`)

Plan: `.agents/plans/einvoice-drafts-finance/implementation_plan.md` (KINDU-5890, KINDU-5891). Quy tắc riêng của phiếu garage (người mua, dòng, thuế): skill `cases-garage` mục 2d.

## 0. Quy tắc bắt buộc: KHÔNG BAO GIỜ phát hành hóa đơn bằng API
User chốt 2026-12-28. Áp dụng cho code, script, cron, smoke và lệnh gọi tay của agent, ở mọi môi trường, kể cả tài khoản test.
- Chỉ được tạo **hóa đơn nháp** (không số, không ký). Kế toán kiểm tra và phát hành trên web SInvoice.
- Cấm gọi hoặc thêm vào code mọi API lập hóa đơn có số, ký số, phát hành (đơn lẻ hoặc theo lô), và API lập hóa đơn thay thế, điều chỉnh, hủy hóa đơn đã phát hành.
- API Viettel được phép: `createOrUpdateInvoiceDraft`, `createInvoiceDraftPreview`, và các API chỉ đọc (`searchInvoiceByTransactionUuid`, `getInvoices`, `getInvoiceRepresentationFile`, `getAllInvoiceTemplates`). Luồng V1 `src/sinvoice` chỉ dùng `createInvoiceDraft`. API ngoài danh sách này phải hỏi user trước.
- Không thêm nút, route, cờ env hay tham số cho phép phát hành. Trạng thái `ISSUED` chỉ được ghi khi tra cứu thấy kế toán đã phát hành trên SInvoice.
- Nếu có yêu cầu phát hành qua API: dừng lại, dẫn quy tắc này và hỏi user; không tự làm.

## 1. Phân tầng
- Core `src/v2/core/engines/sinvoice`: client Viettel, dựng payload, entity khung `BaseEinvoiceDraft`, `AbstractEinvoiceDraftService` (toàn bộ quy trình tạo, xem trước, kiểm tra, thay nháp), hợp đồng `EinvoiceDraftSource`. Không có bảng, không import module.
- Module này: bảng `einvoice_drafts_finance`, đọc tài khoản SInvoice (`helpers/sinvoice-credentials.reader.ts`), service cụ thể `EinvoiceDraftsFinanceService`.
- Nguồn chứng từ: `MANUAL` (`sources/manual-einvoice.source.ts`), `GARAGE_CASE` (`CaseEinvoiceDraftService` của `cases-garage`).

## 2. Thêm nguồn chứng từ mới
1. Cài `EinvoiceDraftSource` (`contracts/einvoice-draft.contract.ts`) trong module chứng từ, `documentType` là chuỗi riêng.
2. Import `EinvoiceDraftsFinanceModule`, gọi `registerSource(...)` trong `onModuleInit`.
3. Không sửa core và không tạo bảng nháp riêng. Nháp tự hiện trong danh sách chung; nhãn nguồn thêm ở locale web `v2.einvoiceDrafts.source`.

## 3. Bảng
- `einvoice_drafts_finance` (migration `20261222140000`, đổi tên từ `case_einvoice_drafts_garage`, giữ dữ liệu; `down` từ chối khi có nháp không thuộc garage). Không có FK tới chứng từ.
- Unique `transaction_uuid`; unique một phần `(document_type, document_id, buyer_role)` khi chưa xóa và chưa `FAILED`.
- Không ghi nháp vào `finance_invoices`: nháp chưa có số, đồng bộ Cổng Thuế về sẽ thành hai bản ghi.

## 4. API (quyền `INVOICES`)
- `GET /` (`page`, `pageSize`, `search`, `status`, `documentType`), `GET :id/pdf`, `POST :id/refresh`.
- `POST manual`, `POST manual/preview`: `documentId` do form sinh, gửi lại cùng mã thì trả nháp đang có (advisory lock theo `documentId`). Nội dung nhập lưu ở `extra_data.manualInput`.
- `POST :id/replace` (`{ manual? }`): nháp cũ còn trên SInvoice hoặc đã phát hành = 409.
- Nháp `ISSUED` được nối với `finance_invoices` theo MST người bán + ký hiệu + số khi đọc danh sách (`financeInvoiceId`), không lưu.

## 5. Lưu ý
- Viettel v2.46 không có API sửa/xóa nháp; `transactionUuid` không dùng lại được.
- Nháp của phiếu garage đã xóa mềm vẫn hiện trong danh sách chung, nhưng thao tác theo phiếu trả 404.
- Chưa có cron hay webhook; trạng thái chỉ đổi khi gọi `refresh`.

## 6. Kiểm tra
- `bunx jest einvoice sinvoice`.
- `node test/smoke/einvoice-drafts-finance.smoke.mjs` (chỉ đọc và các ca 400/404). `E2E_SINVOICE_LIVE=1` tạo nháp thật trên tài khoản đang cấu hình, phải xóa tay trên SInvoice sau đó.
