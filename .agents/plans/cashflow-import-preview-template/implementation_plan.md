# Import sao kê V2: lần import gần nhất, preview, template chuẩn, đối soát (erp-api + erp-web)

Track: T2 (module đã ở v2) · Structure: /erp-api-structure + /erp-ui-structure (kèm /standardize-drawer)
Plane: không theo dõi (phiên làm việc không có công cụ Plane), tạo bù sau. Tiền lệ: KINDU-4283.
Branch: `erp-master` ở cả hai repo, working tree đang sạch. DB trong `.env`: `erp_demo`.

## Context

Drawer import ở `/cashflow-management-v2` chỉ có chọn tài khoản, chọn tệp và bấm Import. So với V1 thiếu ngày import gần nhất và nút xem file. Tài khoản ngoài TCB/BIDV chưa import được: file bị đưa vào parser BIDV và báo lỗi. Người dùng chỉ biết dòng nào mới, dòng nào trùng sau khi đã ghi DB.

Mục tiêu: chọn tài khoản là biết đã import tới đâu, xem và kiểm file trước khi ghi, mọi ngân hàng đều có template, và số dư không sai vì giao dịch trùng.

## Trả lời câu hỏi về số dư và giao dịch trùng

**Số dư đang tự cộng trừ, không lấy từ file.** Công thức: số dư đầu kỳ đã nhập + tổng thu − tổng chi của các dòng chưa xóa (`helpers/cashflow-master.sql.ts`). Cột `balance` trong file chỉ được lưu và hiển thị. Trên `erp_demo`, số tự cộng của cả 3 tài khoản khớp số dư cuối trong file.

**Vì tự cộng nên một dòng trùng lọt vào là số dư sai đúng bằng số tiền đó.**

| Tình huống | Hiện tại | Sau khi sửa |
| :--- | :--- | :--- |
| Import lại đúng file cũ | Nhận ra, không cộng thêm | Giữ nguyên |
| File sau chồng ngày với file trước | Nhận ra theo số tham chiếu | Giữ nguyên |
| **Chọn 2 file chồng ngày trong cùng một lần** | **Lỗi: dòng chung bị ghi hai lần** (bộ đếm lần lặp chạy xuyên qua các file, dòng thứ hai thành `#1`) | Gộp giữa các file, ghi một lần |
| **Hai dòng chung số tham chiếu** (BIDV có 9 cặp: tiền gốc và phí) | Phân biệt theo thứ tự trong file. Thứ tự đổi hoặc file chỉ có một dòng thì **dòng này có thể ghi đè dòng kia** | Khớp theo số tham chiếu + chiều + số tiền |
| **Nhập tay rồi import file, hoặc dùng template không có số tham chiếu** | **Không nhận ra, cộng hai lần** | Đánh dấu "Nghi trùng", mặc định bỏ qua, người dùng quyết định |

Ba dòng in đậm là lỗi suy ra từ code; em sẽ viết test tái hiện trước khi sửa. `erp_demo` hiện không có cặp trùng hoàn toàn nội dung nào.

## Spec

- **AC-1** Chọn tài khoản/sổ quỹ thấy "Upload lần cuối: dd/MM/yyyy · Sao kê tới: dd/MM/yyyy" ở từng lựa chọn và dưới ô đã chọn. Chưa có thì ghi "Chưa import lần nào". Dòng nhập tay không được tính là import.
- **AC-2** Mỗi tệp có nút xem nội dung gốc (xlsx, csv) trước khi import.
- **AC-3** Nút "Kiểm tra" hiện từng dòng Mới / Cập nhật / Trùng / Nghi trùng / Lỗi, kèm tổng thu, tổng chi; không ghi DB. Phải kiểm tra xong mới bấm Import được.
- **AC-4** Tải được template cho mọi tài khoản và sổ quỹ: header in đậm, ghi chú từng cột, cố định dòng đầu, sheet "Ví dụ", sheet "Hướng dẫn". Điền rồi import được. TCB/BIDV vẫn nhận file gốc.
- **AC-5** Dòng sai trong template báo rõ dòng, cột, lý do và chặn import. Dòng có số tiền mà parser ngân hàng không đọc được thì cảnh báo, không bỏ âm thầm.
- **AC-6** Cảnh báo (không chặn) khi số dư trong file bị đứt quãng, hoặc số dư cuối trong file khác số tự cộng sau import.
- **AC-7** Có lịch sử lô theo tài khoản: ngày, người nhập, số dòng, khoảng ngày, tải file gốc, hoàn tác lô cũ.
- **AC-8** Cả ba trường hợp trùng in đậm ở trên có test và không làm sai số dư.

**Ngoài phạm vi**: parser riêng cho file gốc của VCB, MB...; sửa dữ liệu cũ; tự phân loại thu chi; đổi công thức số dư; thay đổi ở V1.

| AC | Task | Kiểm chứng |
| :--- | :--- | :--- |
| 1 | 1.1.1, 2.3.1, 4.1.1 | jest SQL/service, vitest drawer, E2E |
| 2 | 4.2.1 | vitest, E2E |
| 3 | 2.2.2, 2.4.1, 4.2.2 | jest, vitest, smoke (đếm dòng DB trước và sau preview) |
| 4 | 2.1.1, 4.1.1 | jest: tạo template → điền → parse lại đúng; E2E tải file |
| 5 | 2.1.1, 2.1.2 | jest |
| 6 | 2.2.3 | jest với dữ liệu tăng dần, giảm dần, cùng thời điểm |
| 7 | 1.1.1, 2.3.2, 2.4.1, 4.3.1 | jest, vitest, smoke |
| 8 | 2.2.1 | jest, smoke |

## Thiết kế

```mermaid
graph LR
  F[Chọn tài khoản + tệp] --> P[POST import/preview]
  P --> R[Parse: template / TCB / BIDV / Cash]
  R --> L[planImport: so với DB]
  L --> V[Bảng kết quả + cảnh báo số dư]
  V --> I[POST import + skipKeys]
  I --> K[Khóa tài khoản, chạy lại planImport, ghi]
  K --> B[(finance_import_batches)]
  K --> S[(file_attachments)]
```

**DB.** Bảng mới `finance_import_batches`, `id` chính là `import_batch_id`. Cột: nguồn, tài khoản/sổ quỹ, chi nhánh, số dòng tạo/cập nhật/bỏ qua, `date_from`/`date_to`, `created_by`, `created_at`, `rolled_back_at`/`rolled_back_by`. Index theo tài khoản + ngày. Migration backfill từ `cashflow_vouchers_management` (59 lô trên `erp_demo`; lô cũ không có file gốc, đa số không có người nhập). `down()` xóa bảng, không đụng dòng tiền.

**File gốc.** Lưu qua `FileAttachmentCommandService` với owner mới `CASHFLOW_IMPORT_BATCH`, theo mẫu `garage-recon-file.service.ts` và `garage-recon-file-owner.policy.ts`. Không dùng `finance_statement_files` vì bảng này còn trỏ kho `sys_files` cũ. Lưu file lỗi thì import vẫn thành công, trả `filesStored: false` và giao diện báo.

**API** (`api/v2/cashflow-vouchers-management`, quyền theo nguồn qua `CashflowSourceAccessService`):

| Route | Quyền | Ghi chú |
| :--- | :--- | :--- |
| `GET import/template` | CREATE | `bankAccountId` hoặc `cashBookId` |
| `POST import/preview` | CREATE | Multipart như import; trả `rows`, `issues`, `summary`, `balanceCheck` |
| `POST import` (có sẵn) | CREATE | Thêm `skipKeys` tùy chọn (JSON, có giới hạn số phần tử); client cũ vẫn chạy |
| `GET import/batches` | READ | `{ items, pagination }` |
| `GET import/batches/:id/files/:fileId` | READ | Kiểm lô thuộc nguồn và chi nhánh người gọi được xem |
| `DELETE batch/:batchId` (có sẵn) | DELETE | Ghi thêm `rolled_back_*` |

**Logic chính**
- `planImport` là hàm thuần dùng chung cho preview và import, nên hai bên không lệch nhau. Import luôn tính lại trong transaction sau khi khóa tài khoản, không tin kết quả preview từ client.
- Khớp trùng: cùng số tham chiếu, chiều và số tiền là Trùng. Cùng số tham chiếu, cùng chiều, mỗi bên chỉ còn một dòng nhưng số tiền khác là Cập nhật (hiện cũ → mới). Khác chiều là dòng Mới. Giữa các file lấy số lần lặp lớn nhất, không cộng dồn. Khóa cũ trong DB giữ nguyên.
- Nghi trùng: cùng tài khoản, ngày, chiều và số tiền nhưng khác khóa, và ít nhất một bên không có số tham chiếu hoặc là dòng nhập tay.
- Đối soát: so theo thứ tự dòng trong file (thử cả hai chiều), không theo giờ, vì nhiều giao dịch trùng giây.
- Nhận template bằng cặp header "Tiền vào" và "Tiền ra". Còn lại theo mã ngân hàng như hiện nay. Ngân hàng khác mà không dùng template thì báo "Chưa đọc được file gốc của [mã], vui lòng dùng template".

**Template.** Dựng bằng `buildImportTemplate` của `xlsx-core` (có sẵn cố định dòng đầu, ghi chú, dấu bắt buộc). Cột: Ngày giao dịch (*), Tiền vào, Tiền ra, Số dư, Số tham chiếu, Diễn giải (*), Tên đối ứng, TK đối ứng, NH đối ứng, Ngày hiệu lực. Mỗi dòng phải có đúng một trong Tiền vào/Tiền ra. Ví dụ nằm ở sheet riêng để không bị import nhầm thành giao dịch thật. Số tham chiếu và TK đối ứng định dạng text để giữ số 0 đầu. "Hướng dẫn" khuyên TCB/BIDV dùng file gốc và luôn điền số tham chiếu nếu có.

**Sửa kèm**
- Giao diện đang nhận `.xls` nhưng API từ chối: bỏ `.xls` khỏi danh sách và dòng gợi ý.
- Parser TCB gán ngày hiện tại khi không đọc được ngày: đổi thành cảnh báo và không ghi dòng đó.
- Parser sổ quỹ nhận nhầm "Số tham chiếu" là cột Chi.

## Task Breakdown

Đường dẫn: `A/` = `erp-api/src/v2/modules/cashflow-vouchers-management/`, `W/` = `erp-web/src/v2/modules/cashflow-vouchers-management/`. Mỗi task kèm spec cạnh file.

### 1. DB
- [x] **1.1.1** `[NEW]` migration `create-finance-import-batches` + `A/entities/finance-import-batch.entity.ts`, đăng ký `data-source.ts` · DoD: có `up`/`down`, backfill chạy lại không nhân đôi · `bunx jest <migration>.spec.ts`

### 2. API
- [x] **2.1.1** `[NEW]` `A/import/statement-template.schema.ts`, `statement-template.builder.ts` · DoD: AC-4, AC-5 · jest
- [x] **2.1.2** `[MODIFY]` `A/helpers/statement-parsers.ts`, `A/parsers/{tcb,bidv,cash}.parser.ts` · DoD: trả dòng theo từng file kèm số dòng và `issues`; nhận template; hai lỗi parser ở trên · jest
- [x] **2.2.1** `[NEW]` `A/import/statement-import.planner.ts` · DoD: viết test đỏ cho ba trường hợp trùng trước, rồi sửa xanh · jest
- [x] **2.2.2** `[MODIFY]` `A/services/cashflow-import.service.ts`, `[NEW]` `cashflow-import-preview.service.ts` · DoD: cùng dùng planner; preview không ghi; import nhận `skipKeys` và ghi lô · jest
- [x] **2.2.3** `[NEW]` `A/import/statement-balance-check.ts` · DoD: AC-6 · jest
- [x] **2.3.1** `[MODIFY]` `A/helpers/cashflow-master.sql.ts` · DoD: `lastUploadDate` lấy từ lô chưa hoàn tác, `lastStatementDate` bỏ dòng nhập tay; công thức số dư không đổi · jest
- [x] **2.3.2** `[NEW]` `A/services/cashflow-import-batch.service.ts`, `A/helpers/cashflow-import-file-owner.policy.ts`; thêm owner ở `file-owner.types.ts` · DoD: lịch sử, lưu và tải file; kiểm chính sách lưu trữ có cho `.csv` · jest
- [x] **2.4.1** `[NEW]` `A/controllers/cashflow-import.controller.ts` + facade + DTO, chuyển `import` và `batch/:batchId` sang đây, giữ nguyên route · DoD: đủ quyền, giới hạn 10 MB và 5 tệp, audit cho import/hoàn tác · jest controller

### 3. Web: API client
- [x] **3.1.1** `[MODIFY]` `W/api/cashflowImportApi.ts`, `dtos/cashflowManagement.dto.ts`, query + mutation · DoD: bổ sung preview, template, lô, `lastUploadDate`, `lastStatementDate` · vitest

### 4. Web: Drawer
- [x] **4.1.1** `[MODIFY]` `W/drawers/cashflow-import-drawer/*` · DoD: `description` của `V2Combobox` hiện lần import cuối (dùng chuỗi `import.lastUpload` có sẵn), nút template cho mọi tài khoản, bỏ template dựng ở client · vitest
- [x] **4.2.1** `[NEW]` `W/components/molecules/cashflow-import-file-list/` + drawer xem tệp dùng `V2FilePreviewPanel` (mẫu `CalendarPendingFileDetailDrawer`) · vitest + story
- [x] **4.2.2** `[NEW]` `W/components/organisms/cashflow-import-preview/` dùng `V2StandardTable` (mẫu `EmployeeImportRowsTable`) · DoD: lọc theo trạng thái, chọn lại dòng nghi trùng, cảnh báo số dư; đổi tệp hoặc tài khoản thì phải kiểm tra lại · vitest + story
- [x] **4.3.1** `[NEW]` `W/components/organisms/cashflow-import-history/`, tab "Lịch sử" trong drawer · DoD: hoàn tác có xác nhận, chỉ hiện khi có quyền xóa · vitest + story
- [x] **4.3.2** `[MODIFY]` `W/locales/cashflowManagement.{vi,en}.ts` · DoD: đủ VI/EN; hộp xác nhận hoàn tác nhắc import lại file khác nếu file đó cũng chứa các dòng này

### 5. QC
- [x] **5.1.1** `[MODIFY]` `erp-api/test/smoke/cashflow-vouchers-management.smoke.mjs`: preview không ghi, template, 2 file chồng nhau, nghi trùng, số dư trước và sau, lịch sử, hoàn tác
- [x] **5.1.2** `[MODIFY]` `erp-web/e2e/cashflow-management-write-v2.e2e.mjs`: luồng drawer mới, gồm mobile 390×844
- [x] **5.2.1** Cập nhật `SKILL.md` module ở cả hai repo (kèm bỏ phần `legacy/` đã cũ ở erp-api), viết walkthrough

## Kiểm chứng cuối

1. Xác nhận `SELECT current_database()` là `erp_demo` rồi chạy migration.
2. Jest và vitest trong phạm vi module, `bunx tsc --noEmit` ở cả hai repo.
3. Khởi động lại API, chạy smoke rồi E2E. Dữ liệu thử được hoàn tác khi xong.
4. Thử tay: tải template cho một tài khoản, điền 3 dòng trong đó 1 dòng sai, kiểm tra, sửa, import, đối chiếu số dư, hoàn tác.
5. Commit và push chỉ khi anh yêu cầu. API phải lên trước Web.

**Rollback**: hoàn tác code và chạy `down()`. Dòng tiền và route cũ không đổi cấu trúc nên dữ liệu vẫn dùng được.

## Cần anh lưu ý khi duyệt

- **Nghi trùng mặc định bị bỏ qua** trên giao diện. Hai giao dịch thật cùng ngày, cùng số tiền mà thiếu số tham chiếu sẽ cần anh tick lại.
- **Template còn lỗi thì chặn cả file**, không ghi một phần, để tránh sót dòng mà không biết.
- **Tiền lệ trên Plane chưa tra được** vì phiên này không có công cụ Plane. Theo plan trong repo: KINDU-4283 (4284..4305) là đợt làm drawer import hiện tại. Đề xuất tạo Story mới liên kết tới đó.

Consistency Check: đạt, trừ bước tra Plane nêu trên.
