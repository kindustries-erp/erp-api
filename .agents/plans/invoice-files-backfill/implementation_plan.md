# Plan: Đưa lại tệp đính kèm PDF/XML hóa đơn vào V2 (backfill `file_attachments`)

Track: N/A (vận hành dữ liệu, không đổi code) · Structure: N/A (không chạm cấu trúc code) · Repo: `erp/erp-api` (`erp-master`) · RequestFeedback: false · Plane: KINDU-2969 (task 2970–2975) · Scope chốt: chỉ erp_greenway_production

## Context

Ngày 2026-11-16, erp-web (`b7af1799`, `adcc1b79`) chuyển toàn bộ màn hình hóa đơn V1 và V2 sang đọc file qua `/api/v2/invoices/:id/attachments`. API này chỉ đọc bảng `file_attachments`. Script backfill dữ liệu V1 sang bảng này đã có sẵn nhưng chưa chạy trên production. Vì vậy UI chỉ còn thấy 145 file được ghi tự động từ 17/11. Object trên R2 và dữ liệu V1 vẫn còn nguyên.

Kết quả preview (SELECT, read-only) trên `erp_greenway_production`:

| Nguồn | Ứng viên | Đã có ở V2 | Sẽ thêm |
|---|---|---|---|
| `erp_attachments` | 4.129 | 0 | 4.129 |
| `erp_invoices.pdf_file_key` | 457 | 0 | 457 |
| `erp_invoices.xml_file_key` | 1.604 | 137 | 1.467 |
| `erp_invoices.pdf_files` | 0 (đã gộp trùng) | | |

Mục tiêu: hóa đơn cũ hiện lại đủ PDF/XML ở tab Tài liệu (V1 và V2) và ở trang `/file-attachments`, không sửa code và không copy object R2.

## Thiết kế

```mermaid
graph LR
  A[erp_attachments + erp_invoice_attachments] --> D[dedup theo invoice_id, file_key]
  B[erp_invoices.pdf_file_key / xml_file_key / pdf_files] --> D
  D -->|INSERT ... ON CONFLICT DO NOTHING| F[file_attachments origin=LEGACY]
  F --> API[/api/v2/invoices/:id/attachments] --> UI[Tab Tài liệu V1/V2]
```

- Công cụ: [backfill-invoice-files.ts](src/v2/modules/file-attachments-management/scripts/backfill-invoice-files.ts) và [backfill-invoice-files.sql.ts](src/v2/modules/file-attachments-management/scripts/backfill-invoice-files.sql.ts). Script mặc định chạy dry-run (transaction rồi ROLLBACK). Muốn ghi phải có `--apply --confirm=<tên DB>`. Chạy lại an toàn nhờ unique một phần `(owner_type, owner_id, file_key) WHERE is_deleted=false`.
- Script chỉ INSERT, không UPDATE hay DELETE dữ liệu V1, cũng không đụng R2.
- Rollback: xóa đúng các dòng vừa thêm, lọc theo `origin='LEGACY' AND legacy_source <> 'erp_invoices.xml_file_key' AND created_at < '2026-11-17'` hoặc theo mốc thời gian chạy đã ghi lại ở Task 1.1.2. Trước khi ghi, em backup bảng `file_attachments` bằng `pg_dump -t` (chỉ bảng này).
- Bảo mật: không in mật khẩu DB. Chỉ chạy bằng file env tường minh và kiểm `current_database()` trước khi ghi.
- Đồng thời: INSERT nằm trong một transaction. Đường ghi tự động chạy song song không gây xung đột nhờ `ON CONFLICT DO NOTHING`.

## Phạm vi

- In-scope: tenant `erp_greenway_production` (nơi anh đang thấy lỗi), `erp_greenway_test` (DB test), và các tenant greenway-staging, klotus-production, klotus-staging nếu dry-run cho thấy còn thiếu.
- Out-of-scope: sửa code API/web; copy hoặc dọn object R2; xử lý hóa đơn đã xóa mềm (script bỏ qua và chỉ báo số lượng).

## Task Breakdown

### Phase 1: DB (production greenway)

- [ ] **Task 1.1.1: Dry-run backfill trên production**
  - **Phân hệ**: DB | **Ưu tiên**: P0 | **Plane**: `[file-attachments-management] 1.1.1`
  - **Files**: không sửa file
  - **DoD**: log ghi `current_database(): erp_greenway_production` và số dự kiến khớp bảng preview ở trên (khoảng 6.053 dòng mới).
  - **Verification**: `bun src/v2/modules/file-attachments-management/scripts/backfill-invoice-files.ts .env`
- [ ] **Task 1.1.2: Backup bảng và ghi thật**
  - **Phân hệ**: DB | **Ưu tiên**: P0 | **Plane**: `[file-attachments-management] 1.1.2`
  - **Files**: backup `pg_dump -t file_attachments` vào scratchpad, ngoài repo
  - **DoD**: em báo tên DB cho anh trước khi ghi. Số dòng inserted bằng số dự kiến ở Task 1.1.1. Có ghi lại mốc thời gian chạy.
  - **Verification**: `bun …/backfill-invoice-files.ts .env --apply --confirm=erp_greenway_production`, sau đó chạy lại dry-run và thấy inserted = 0.
- [ ] **Task 1.1.3: Đối soát số liệu sau backfill**
  - **Phân hệ**: DB | **Ưu tiên**: P0
  - **DoD**: `SELECT legacy_source-prefix, count(*) FROM file_attachments GROUP BY 1` khớp số ứng viên. Số hóa đơn có file trong V2 xấp xỉ số hóa đơn có file trong V1.
  - **Verification**: psql chạy SELECT ở chế độ read-only.

### Phase 2: DB (các tenant còn lại)

Anh chốt 2026-12-04: bỏ, chỉ chạy greenway production.

### Phase 3: API/UI

Không đổi code. Có thể bỏ qua.

### Phase 4: QC

- [ ] **Task 4.1.1: Kiểm R2 bằng mẫu ngẫu nhiên**
  - **DoD**: lấy 30 dòng `origin='LEGACY'` ngẫu nhiên, mở qua `GET /api/v2/invoices/:id/attachments/:aid/content` trên API local trỏ tới production và nhận 200. Key nào 404 thì liệt kê để anh quyết định.
  - **Verification**: script đọc trong scratchpad (curl bằng token tài khoản `ai-test-*`), không ghi.
- [ ] **Task 4.1.2: Kiểm UI**
  - **DoD**: mở 3 hóa đơn cũ có PDF/XML ở `/invoices` (drawer, tab Tài liệu) và `/file-attachments`. File hiện đủ, xem trước được PDF, tải được XML.
  - **Verification**: trình duyệt với tài khoản E2E.
- [ ] **Task 4.1.3: Knowledge-sync**
  - **Files**: `[MODIFY]` [erp/erp-api/.agents/skills/modules/file-attachments-management/SKILL.md](.agents/skills/modules/file-attachments-management/SKILL.md)
  - **DoD**: ghi trạng thái backfill theo từng tenant (ngày chạy, số dòng) và ghi chú: "khi chuyển UI sang V2 cho tenant mới phải chạy backfill trước". Commit trên `erp-master` qua `/erp-git-workflow`.
  - **Verification**: `git diff --stat` chỉ có file SKILL.md.

## Tiền lệ trên Plane

| Item | Trạng thái | Ghi chú |
|---|---|---|
| KINDU-2755 → 2762 `[file-attachments-management] 1. Enhance bảng tài liệu…` | đã có | Tính năng UI/API, không có task backfill |
| KINDU-1122 `Task 3.3.1 Đổi tên module web → file-attachments-management` | cũ | Đợt chuyển V1 → V2, không thấy task chạy backfill production |

Đề xuất: tạo Story mới `[file-attachments-management] 2. Backfill tệp hóa đơn V1 sang V2` có liên kết tới KINDU-2755.

## Truy vết AC

| AC | Task | Verification |
|---|---|---|
| AC-1 Hóa đơn cũ trên production hiện đủ PDF/XML | 1.1.1–1.1.3, 4.1.2 | dry-run/apply, SELECT, UI |
| AC-2 File mở được (object R2 còn) | 4.1.1 | mẫu 30 file trả 200 |
| AC-4 Tri thức cập nhật | 4.1.3 | diff SKILL.md |

Consistency Check: đạt.

## Quyết định

1. Chỉ greenway production.
2. Theo dõi trên Plane: KINDU-2969.
