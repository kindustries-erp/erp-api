# Story B (KINDU-5193): chuẩn hóa core đối soát, giải thích bằng hình

Nguồn: `implementation_plan.md` cùng thư mục, đã đối chiếu với code ngày 21/12/2026. Ảnh chụp từ các lần chạy E2E trên demo (19/12/2026), tài khoản `ai-test-admin`. Mục "Sau" là thiết kế, chưa có ảnh thật.

**Hiện trạng (21/12/2026):** Story A (KINDU-5229) đã chia `src/v2/core` thành 4 tầng `platform/engines/data/flows` và làm trước phần khung core. Đã xong: khung core `core/engines/reconciliation` và `BaseReconciliationBatchEntity`. Migration đã viết nhưng đang nằm ở `wip/`. Mọi việc còn lại chưa làm. Xem mục 4.

## 1. Đối soát bằng file là gì

Người dùng tải file Excel đang cần đối soát, sửa trong Excel, tải lên, xem hệ thống tìm ra thay đổi nào, tick chọn rồi bấm áp dụng. Hệ thống có hai luồng làm đúng việc đó:

| | Luồng A: Sao kê / sổ quỹ | Luồng B: Thu chi PDV garage |
|---|---|---|
| Module API | `netoff-flow-finance` | `cashflow-garage/reconciliation` |
| Áp thay đổi qua | `core/flows/netoff` | `core/flows/debts` (`recordVoucherWithin`) |
| Bảng lô | `finance_reconciliation_batches` | `reconciliation_batches_garage` |

### Luồng người dùng (cả hai luồng giống nhau)

```mermaid
flowchart LR
  S1[1. Tải file Excel<br/>có sẵn số liệu hiện tại] --> S2[2. Sửa trong Excel]
  S2 --> S3[3. Tải file lên]
  S3 --> S4{Hệ thống so sánh<br/>file với dữ liệu hiện tại}
  S4 --> S5[4. Bảng xác nhận thay đổi<br/>Lúc tải / Hiện tại / Theo file]
  S5 --> S6[5. Tick chọn, bấm Áp dụng]
  S6 --> S7[Lô chuyển Đã áp dụng]
  S7 --> S8[Có thể Hoàn tác]
```

Ảnh luồng A, màn hình đối chiếu sổ quỹ (3 bước: tải file, tải file đã sửa, xác nhận thay đổi):

![A - đối chiếu sổ quỹ](assets/A-sao-ke-doi-chieu.png)

Ảnh luồng B, cùng 3 bước, khác ở chỗ có hướng dẫn dài và cột "Mã PDV":

![B - đối chiếu thu chi garage](assets/B-garage-doi-chieu.png)

## 2. Trước Story B

### 2.1 Cấu trúc code

```mermaid
flowchart TB
  CORE[core/engines/reconciliation<br/>hợp đồng + 2 engine diff<br/>+ BaseReconciliationBatchEntity, chưa ai dùng]
  subgraph A[Luồng A: netoff-flow-finance]
    A1[Bảng lô finance_reconciliation_batches]
    A2[Vòng đời lô, lưu file, workbook, lịch sử<br/>tự viết]
    A3[Chưa có: bỏ lô, file kết quả]
  end
  subgraph B[Luồng B: cashflow-garage/reconciliation]
    B1[Bảng lô reconciliation_batches_garage]
    B2[Vòng đời lô, lưu file, workbook, lịch sử<br/>tự viết, trùng ý với A]
    B3[Có: bỏ lô, file kết quả]
  end
  A --> CORE
  B --> CORE
```

Ghi chú: trước Story A core này tên là `reconciliation-file-core` và chỉ có hợp đồng + engine diff. Story A đã dời sang `core/engines/reconciliation` và thêm base entity.

### 2.2 Ba vấn đề, kèm bằng chứng từ ảnh

1. **Code trùng.** Hai module cùng tự viết vòng đời lô, lưu file, đọc/ghi workbook, lịch sử. Cả hai entity vẫn `extends CoreAuditedEntity` và tự khai kiểu trạng thái riêng.
2. **Tên lệch rule.** Bảng A là `finance_reconciliation_batches`, sai rule `<gốc>_<hậu tố>`. B còn 45 file mang tiền tố `garage-recon-` / `garage-case-reconciliation`. File A đã là `reconciliation-*`, nhưng class A (`ReconciliationBatch`, `NetoffReconciliation*`) và class B (`GarageRecon*`) khác kiểu.
3. **Tính năng lệch.** Xem hai ảnh lịch sử dưới đây.

Lịch sử luồng A. Cột trạng thái chỉ có "Đã áp dụng", "Chưa áp dụng", "Đã hoàn tác", "Đã xuất file". Không có "Đã bỏ", không có nút tải file kết quả:

![A - lịch sử](assets/A-sao-ke-lich-su.png)

Lịch sử luồng B. Có trạng thái "Đã bỏ" (các lô chờ bị bỏ khi upload hoặc áp lô mới) và cột "Đã áp / thay đổi" dạng `2/3`:

![B - lịch sử](assets/B-garage-lich-su.png)

Vì sao lịch sử chậm: cột "Đã áp / thay đổi" hiện được đếm bằng cách đọc cả jsonb `changes` của từng lô, mỗi lần mở lịch sử (`reconciliation.mapper.ts:17` ở A, `garage-recon-query.service.ts:30` ở B).

## 3. Sau Story B

### 3.1 Cấu trúc code

```mermaid
flowchart TB
  subgraph CORE[core/engines/reconciliation: core chuẩn, có entity]
    C1[Hợp đồng + engine diff ✅ đã có]
    C2[BaseReconciliationBatchEntity ✅ đã có]
    C3[Helper workbook: meta, đọc cột theo tiêu đề,<br/>ghi cột Kết quả, tên file kết quả]
    C4[AbstractReconciliationBatchService<br/>lock, discard, discardSiblings, markApplied, revert]
    C5[AbstractReconciliationFileService<br/>store, read, storeResult, readResult]
    C6[AbstractReconciliationQueryService<br/>lịch sử không đọc changes]
    C7[Base owner policy + helper audit]
  end
  A[ReconciliationFinance*<br/>bảng reconciliation_batches_finance<br/>chỉ còn: cột, snapshot, apply/revert] --> CORE
  B[ReconciliationGarage*<br/>bảng reconciliation_batches_garage<br/>chỉ còn: cột, snapshot, apply/revert] --> CORE
  A -->|apply / revert| N[core/flows/netoff]
  B -->|apply / revert| D[core/flows/debts]
```

Quy tắc: core không import module và không chứa tên module. Lệnh áp của cả hai luồng kế thừa `AbstractFlow` (`flows/base`) và trả `FlowResult`. A đã làm (`ReconciliationApplyService`), B chưa. Module nào muốn đối soát bằng file chỉ khai báo cột, snapshot, cách đọc số hiện tại và apply/revert nghiệp vụ.

### 3.2 Đổi tên

| Loại | Trước | Sau |
|---|---|---|
| Core | `reconciliation-file-core` | `core/engines/reconciliation` (✅ đã đổi ở Story A) |
| Bảng A | `finance_reconciliation_batches` | `reconciliation_batches_finance` |
| Bảng B | `reconciliation_batches_garage` | giữ nguyên |
| File B | `garage-recon-*` | `reconciliation-*` |
| Class | `GarageRecon*`, `GarageCaseReconciliation*` | `ReconciliationGarage*` |
| File A | `reconciliation-*` | giữ nguyên (đã đúng) |
| Class A | `ReconciliationBatch`, `NetoffReconciliation*` | `ReconciliationFinance*` |
| Web API | `caseReconciliationApi`, `cashflowReconciliationApi` | `reconciliationGarageApi`, `reconciliationFinanceApi` |
| Drawer web | `GarageCaseReconciliationDrawer`, `cashflow-reconciliation-drawer/` | `reconciliation-garage-drawer/`, `reconciliation-finance-drawer/` |
| Key locale | `v2.garageCaseReconciliation.*` | `v2.reconciliationGarage.*` |

Giữ nguyên (đã lưu trong DB hoặc log, đổi sẽ cắt đôi lịch sử): route, permission, `FileOwnerType`, `actionType` audit.

### 3.3 Vòng đời lô sau khi A có bỏ lô và file kết quả

```mermaid
stateDiagram-v2
  [*] --> PENDING: Upload file, hệ thống so sánh
  PENDING --> APPLIED: Bấm Áp dụng
  PENDING --> DISCARDED: Upload hoặc áp lô khác cùng file xuất<br/>hoặc bấm Bỏ lô
  APPLIED --> REVERTED: Hoàn tác
  APPLIED --> APPLIED: Lưu file kết quả ket-qua.xlsx
  DISCARDED --> [*]
  REVERTED --> [*]
```

Sao kê (A) thêm được ba thứ mà garage (B) đã có:
- `POST :batchId/discard` (audit `NETOFF_RECONCILIATION_DISCARD`).
- Áp xong lưu `<tên>-ket-qua.xlsx`, tải bằng `GET :batchId/file?variant=result`. Mỗi dòng có nhãn: Đã áp dụng / Bỏ qua / Lỗi: … / Không đổi.
- UI hiện nút "Bỏ lô", "Tải file kết quả" và cột "Đã áp / thay đổi".

### 3.4 Lịch sử nhanh hơn (DB)

```mermaid
flowchart LR
  subgraph Trước
    Q1[Mở lịch sử] --> Q2[SELECT cả jsonb changes] --> Q3[Đếm bằng code]
  end
  subgraph Sau
    R1[Mở lịch sử] --> R2[SELECT change_count, applied_count<br/>không đọc changes]
  end
```

Migration `standardize-reconciliation-batches` (đã viết, đang nằm ở `wip/` với timestamp `20261218100000`; khi chuyển về `src/migrations` phải đổi timestamp mới hơn `20261221100000`):
1. Đổi tên bảng A, kèm PK, FK, index.
2. Thêm `change_count`, `applied_count` cho cả hai bảng, backfill từ jsonb.
3. Thêm index GIN trên `reconciliation_batches_garage.case_ids`.
4. `down()` làm ngược đúng thứ tự. Dữ liệu nghiệp vụ không đổi vì cột đếm chỉ là dẫn xuất.

## 4. Tiến độ theo từng task (đối chiếu code 21/12/2026)

| Task | Việc | Theo code | Plane |
|---|---|---|---|
| 1.1.1 | Migration | ⚠️ Viết xong, đang ở `wip/` | KINDU-5194 Done, cần về In Progress |
| 2.1.1 | Khung core | ✅ | KINDU-5195 Done |
| 2.1.2 | Base entity | ✅ (không đưa `dateFrom/dateTo` vào base) | KINDU-5196 Done |
| 2.1.3 | Helper workbook core | ❌ | KINDU-5197 Todo |
| 2.1.4 | Abstract services core | ❌ (manifest đã khai, thư mục `services/` chưa có) | KINDU-5198 Todo |
| 2.2.1 | B dùng core + `AbstractFlow` | ❌ | KINDU-5199 Todo |
| 2.2.2 | B đổi tên 45 file | ❌ | KINDU-5200 Todo |
| 2.3.1 | A dùng core, đổi class + bảng | ❌ | KINDU-5201 Todo |
| 2.3.2 | A bỏ lô | ❌ | KINDU-5202 Todo |
| 2.3.3 | A file kết quả | ❌ | KINDU-5203 Todo |
| 3.1.1 | Web garage đổi tên | ❌ | KINDU-5204 Todo |
| 3.1.2 | Web sao kê đổi tên | ❌ | KINDU-5205 Todo |
| 3.1.3 | Port sao kê (core web đã hỗ trợ `discard`, `downloadResult`) | ❌ | KINDU-5206 Todo |
| 4.1.1–4.2.2 | QC, tri thức, giao hàng | ❌ (rule tên core đã có từ Story A) | KINDU-5207…5210 Todo |

```mermaid
pie showData
  title Task Story B theo code
  "Xong" : 2
  "Viết xong, chưa vào src" : 1
  "Chưa làm" : 14
```

## 5. Giao hàng

```mermaid
flowchart LR
  P1[Phase 1 DB<br/>1 task: migration + spec] --> P2[Phase 2 API<br/>core, B lên core, A lên core,<br/>A bỏ lô, A file kết quả]
  P2 --> P3[Phase 3 Web<br/>đổi tên 2 drawer,<br/>port A thêm discard + downloadResult]
  P3 --> P4[Phase 4 QC<br/>smoke A+B trên erp_demo,<br/>E2E A+B, cập nhật skill + AFFiNE,<br/>commit + push, CI xanh]
```

Kiểm "xong": jest hai module và core, vitest web, smoke và E2E cả A và B vẫn pass (hành vi cũ không đổi), và `grep` không còn tên cũ ngoài các migration cũ.

## 6. Rủi ro

- Migration đổi tên bảng A chạy tự động khi deploy. Demo đổi ngay khi push `erp-master`. Greenway và klotus chỉ đổi khi anh yêu cầu sync, và phải đi cùng migration (pipeline đã đảm bảo thứ tự).
- Ngoài phạm vi: drawer review cho A, và cấn trừ garage qua netoff-flow (Story 2, plan riêng).
