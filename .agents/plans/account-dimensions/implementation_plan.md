# Tài khoản kế toán theo chi nhánh và hóa đơn (hậu tố XXY), Đợt 1: Kế Hoạch Triển Khai (erp-api + erp-web)

Track: T2 (mở rộng các module đã ở V2, không đụng V1 ngoài mirror sẵn có)
Structure: /erp-api-structure + /erp-ui-structure
Consistency Check: đạt (bảng truy vết AC bên dưới; không có task mồ côi)
Plane: Module `account-dimensions`; Story KINDU-5375 (Phase 1–2, task KINDU-5377…5398, Cycle 2026-12-22) và Story KINDU-5376 (Phase 3–5, task KINDU-5399…5413, Cycle 2026-12-29). Dùng lại hai cycle tuần sẵn có, không tạo cycle mới vì lịch cycle KINDU đã kín tới 2028.
RequestFeedback: true
Slug lưu bản chốt: `erp/erp-api/.agents/plans/account-dimensions/implementation_plan.md`

## Context

Hệ thống đã gắn chi nhánh lên chứng từ, nhưng tài khoản kế toán không biết chi nhánh và không phân biệt giao dịch có hay không có hóa đơn. Rà soát `/erp-review` (2026-12-20, DB `erp_demo`) cho thấy:

- `chart_of_accounts_management` chỉ có mã, tên, loại, `parent_id`. Không có liên kết chi nhánh.
- Engine hạch toán chọn tài khoản cố định theo quy tắc; chi nhánh chỉ được chép lên dòng bút toán.
- Chi nhánh (`PQ`, `ĐT`, `LVL`) chưa có mã số.
- 159 mã hàng garage chưa có nhóm và chưa gắn tài khoản nào.

Anh đã chốt:
- Tài khoản con mang mã `<mã gốc><XX><Y>`: XX là mã số chi nhánh, Y = 1 có hóa đơn, Y = 0 không hóa đơn. Luôn đủ XXY.
- Chiều dữ liệu (tài khoản gốc, chi nhánh, cờ hóa đơn) là nguồn chuẩn, mã do hệ thống sinh.
- Y là thuộc tính cố định của chứng từ. Phân hệ hóa đơn luôn Y = 1; thu chi, mua bán, kho có thể Y = 0.
- Áp trước cho 156, 131, 331, 511, 632. Các nhóm khác (CCDC 153/242, phụ tùng, hoa hồng 641, TSCĐ 211/214) bật sau bằng cùng công tắc, không cần code thêm.
- Hàng kho gắn tài khoản theo nhóm hàng, mã hàng được ghi đè.

Kết quả mong đợi của Đợt 1: bút toán từ hóa đơn và thu chi rơi vào đúng tài khoản con theo chi nhánh và Y; hàng kho có sẵn tài khoản kho, doanh thu, giá vốn để Đợt 2 dùng.

## 🔎 Tiền lệ trên Plane

- `[chart-of-accounts-management]` KINDU-4586…4595 (chuyển tài khoản sang V2): đã xong. Quyết định: tạo mới có liên kết.
- `[posting-rules-finance]` KINDU-4688/4693/4694, `[posting-flow-finance]` KINDU-4644: đã xong. Quyết định: tạo mới có liên kết.
- Không có work item nào về tách tài khoản theo chi nhánh hoặc cờ hóa đơn.

## 📝 Spec

**Mục tiêu**: tài khoản con theo chi nhánh và hóa đơn được sinh tự động, và hạch toán V2 tự chọn đúng tài khoản con.

**Phạm vi**
- Mã số chi nhánh `branch_no`.
- Công tắc tách trên tài khoản, sinh tài khoản con, chặn hạch toán tay vào tài khoản mẹ đã tách.
- Cờ hóa đơn trên phiếu thu chi V2 và trên dòng bút toán.
- Engine và luồng hạch toán chọn tài khoản con.
- Nhóm hàng garage và tài khoản theo nhóm, ghi đè theo mã hàng.
- UI tương ứng trên `erp-web` V2.

**Ngoài phạm vi (Đợt 2, plan riêng)**
- Phiếu xuất kho sinh từ phiếu dịch vụ, sổ kho hóa đơn (kho ảo), danh mục xuất hóa đơn, hạch toán từ kho.
- Tách lại chi nhánh PQ/ĐT cho phiếu garage và VinFast; lấp `branch_id` còn trống.
- Thay cách chia đều tiền của chứng từ nhiều chi nhánh.
- Màn hình và bảng V1.

**Tiêu chí chấp nhận**

| AC | Nội dung | Task | Verification |
| :--- | :--- | :--- | :--- |
| `AC-1` | Chi nhánh có `branchNo` 2 chữ số, unique, không đổi được khi đã có tài khoản con | 1.1.1, 1.2.1, 2.1.1, 2.2.1, 5.1.1 | spec `abstract-branch-command` case trùng mã và khóa đổi |
| `AC-2` | Bật tách trên 156 sinh đủ con cho mọi tài khoản lá (1561, 1562, 1563) × chi nhánh × Y, mã đúng `<gốc><XX><Y>`; chạy lại không sinh trùng | 1.1.2, 1.2.1, 2.1.2, 2.2.2, 2.2.3, 2.3.1 | spec `account-dimension.helper` và `chart-of-account-dimension.service` |
| `AC-3` | Tài khoản mẹ đã tách có `isPostable = false`; bút toán tay và dòng quy tắc không chọn được tài khoản con trực tiếp sai chi nhánh | 2.2.4, 2.4.3 | spec `journal-entry-command` case từ chối |
| `AC-4` | Bút toán từ hóa đơn chi nhánh PQ vào tài khoản con `…011`; hóa đơn luôn Y = 1 | 2.4.1, 2.4.2, 2.4.4 | spec `posting.engine` + `posting-dimension.resolver` |
| `AC-5` | Phiếu thu chi có `hasInvoice`; phần cấn vào hóa đơn luôn Y = 1, phần còn lại theo `hasInvoice` | 1.1.3, 1.2.1, 2.1.3, 2.4.1, 2.4.5 | spec `cashflow-posting-source.adapter` |
| `AC-6` | Thiếu tài khoản con hoặc thiếu chi nhánh: hạch toán vào tài khoản gốc, cảnh báo `CHILD_ACCOUNT_MISSING`, không duyệt được | 2.4.2, 2.4.3 | spec resolver case thiếu |
| `AC-7` | Đổi chi nhánh hoặc `hasInvoice` của chứng từ làm bút toán chờ duyệt thành stale; chứng từ không dính tài khoản tách giữ nguyên fingerprint cũ | 2.4.1 | spec `fingerprintSource` hai chiều |
| `AC-8` | Nhóm hàng có 3 tài khoản (kho, doanh thu, giá vốn); mã hàng trả tài khoản hiệu lực (ghi đè trước, nhóm sau) | 1.1.4, 1.2.1, 2.5.1, 2.5.2, 2.5.3 | spec `garage-item-account.resolver` |
| `AC-9` | UI: nhập mã số chi nhánh, bật tách và sinh tài khoản con, thấy chi nhánh và Y trên dòng bút toán, chọn `hasInvoice` trên phiếu thu chi, cấu hình tài khoản nhóm hàng | 3.x, 4.x | vitest từng component + E2E 5.2.1 |

## ⚠️ User Review Required

> - **Không phá dữ liệu cũ**: mọi cột mới nullable hoặc có default; công tắc tách mặc định tắt. Chưa bật thì hạch toán chạy y như hiện tại.
> - **Bật tách là thao tác tay của kế toán** trên từng tài khoản mẹ, không tự bật trong migration. Sau khi bật, các bút toán chờ duyệt dính tài khoản đó sẽ thành stale và cần đồng bộ lại.
> - **Bút toán đã duyệt không bị viết lại.** Số dư cũ nằm ở tài khoản gốc; việc chuyển số dư đầu kỳ sang tài khoản con là bút toán tay của kế toán, ngoài phạm vi.
> - **Chứng từ nhiều chi nhánh** vẫn chia đều như hiện tại, mỗi phần vào tài khoản con của chi nhánh đó.
> - **Mirror V1**: tài khoản con cũng được chép sang `erp_chart_of_accounts` qua mirror sẵn có, nên dropdown V1 sẽ thấy thêm tài khoản.
> - **Mã số chi nhánh đề xuất**: 01 Phổ Quang, 02 Đào Trí, 03 Lê Văn Lương; 00 để dành. Anh nhập trên UI, migration không tự gán.

## ❓ Open Questions

- [ ] `[CẦN LÀM RÕ]` Phiếu thu chi cũ chưa có `hasInvoice`. Giả định nếu anh không trả lời: để `null`, khi dính tài khoản tách thì báo `CHILD_ACCOUNT_MISSING` cho tới khi kế toán chọn.
- [ ] `[CẦN LÀM RÕ]` Tên nhóm hàng ban đầu. Giả định: không seed, kế toán tự tạo nhóm trên UI.

## 🏛️ Thiết kế kỹ thuật

### Luồng

```mermaid
graph LR
    S[Hóa đơn / Phiếu thu chi] --> A[Adapter: branchIds + invoiceFlag]
    A --> E[buildPosting: dòng theo tài khoản gốc, mỗi dòng có invoiceFlag]
    E --> B[splitLinesByBranch: gán branchId]
    B --> R[resolveDimensionAccounts: gốc + chi nhánh + Y -> tài khoản con]
    R --> J[(journal_entry_lines_finance)]
    R -. thiếu con .-> W[warning CHILD_ACCOUNT_MISSING]
```

Quy tắc hạch toán tiếp tục trỏ tài khoản gốc (59 dòng quy tắc hiện có không đổi). Các mã hard-code `131`, `331`, `T000x`, `1111`, `1121` vẫn tra theo tài khoản gốc.

### Database Contract (migration có `up()` và `down()`)

| Bảng | Thay đổi |
| :--- | :--- |
| `branches_management` | `branch_no varchar(2) null`; unique partial `(branch_no) where not is_deleted and branch_no is not null` |
| `chart_of_accounts_management` | `is_split boolean default false`, `is_postable boolean default true`, `base_account_id uuid null` (FK chính bảng), `branch_id uuid null`, `invoice_flag smallint null` (check 0/1); unique partial `(base_account_id, branch_id, invoice_flag) where not is_deleted and base_account_id is not null` |
| `journal_entry_lines_finance` | `invoice_flag smallint null` |
| `cashflow_vouchers_management` | `has_invoice boolean null` |
| `item_groups_garage` (mới) | `id`, `group_code` unique, `group_name`, `inventory_account_id`, `revenue_account_id`, `cogs_account_id`, `is_active`, `extra_data`, `is_deleted`, timestamps |
| `items_garage` | `inventory_account_id`, `revenue_account_id`, `cogs_account_id` (uuid null, ghi đè). Cột `item_group` sẵn có lưu `group_code` |

Tài khoản con: `parent_id` = tài khoản lá gốc, `base_account_id` = tài khoản lá gốc, `account_type` kế thừa. Tài khoản lá gốc chuyển `is_postable = false` khi đã có con.

### API Contract

| Endpoint | Thay đổi | Quyền |
| :--- | :--- | :--- |
| `PATCH api/v2/branches-management/:id` | nhận `branchNo` | quyền sửa chi nhánh hiện có |
| `PATCH api/v2/chart-of-accounts-management/:id` | nhận `isSplit` | quyền sửa tài khoản hiện có |
| `POST api/v2/chart-of-accounts-management/:id/generate-children` (mới) | body `{ branchIds?: uuid[] }`, trả `{ items, extraData: { created, skippedExisting } }` | quyền sửa tài khoản |
| `GET api/v2/chart-of-accounts-management` | thêm `isSplit`, `isPostable`, `baseAccountId`, `branchId`, `branch`, `invoiceFlag`; filter `postableOnly` | quyền xem |
| `GET api/v2/journal-entries-finance/:id` | dòng thêm `invoiceFlag`, cảnh báo `CHILD_ACCOUNT_MISSING` | không đổi |
| Phiếu thu chi V2 (create/update/response) | thêm `hasInvoice` | không đổi |
| `api/v2/items-garage/groups` (mới, CRUD) | `groupCode`, `groupName`, 3 `…AccountId` | resource `garage_items` |
| `api/v2/items-garage` | nhận 3 `…AccountId` ghi đè; response thêm `effectiveAccounts` | không đổi |

Mẫu JSON đã gửi trong hội thoại ngày 2026-12-20 là contract tham chiếu (bỏ `splitByBranch`/`splitByInvoice`, thay bằng một cờ `isSplit`).

### Hàm và file dùng lại

- `account-tree.helper.ts` (`erp-api/src/v2/core/data/chart-of-accounts/helpers/`): duyệt cây để tìm tài khoản lá.
- `legacy-chart-of-account-mirror.service.ts`: mirror V1, gọi lại sau khi sinh con.
- `splitLinesByBranch` (`journal-entries-finance/helpers/journal-entry.helper.ts`): giữ nguyên, resolver chạy ngay sau nó ở 3 chỗ gọi trong `journal-entry-command.service.ts` (dòng 64, 89, 247).
- `buildPosting`, `fingerprintSource` (`core/flows/posting/engines/posting.engine.ts`): mở rộng, giữ hàm thuần.
- `BranchReferenceService` (`branches-management/services/branch-reference.service.ts`): đọc chi nhánh và `branchNo`.
- Web: `core/chart-of-accounts` (drawer, bảng, form sections), `useChartAccountOptionsQuery` cho select tài khoản.

### Security & Concurrency Checklist

- [ ] `@RequirePermissions(...)` dùng hằng số sẵn có của từng module cho endpoint mới.
- [ ] Sinh tài khoản con chạy trong một transaction, khóa `pessimistic_write` trên tài khoản mẹ; unique index chặn sinh trùng khi hai người bấm cùng lúc.
- [ ] DTO đủ `class-validator` (`branchNo` regex `^\d{2}$`, `invoiceFlag` 0/1, UUID).
- [ ] Mutation mới đi qua audit layer chung.
- [ ] Đối chiếu `erp-api-truth/references/security-baseline.md` khi báo xong.

### Rollback

- Code: revert commit; công tắc tách mặc định tắt nên hành vi về như cũ.
- Dữ liệu: tắt `isSplit` trên tài khoản mẹ rồi đồng bộ lại bút toán chờ duyệt. Tài khoản con đã có bút toán duyệt thì không xóa (chặn xóa sẵn có).
- Schema: `migration:revert` gỡ cột và bảng mới. Backup DB trước khi chạy migration ở staging và production (skill `db-migrate`).

## 📋 Task Breakdown 3 Cấp & DoD

Lịch trên Plane: Phase 1 ngày 2026-12-22, Phase 2 từ 2026-12-23 đến 2026-12-25, Phase 3 ngày 2026-12-29, Phase 4 ngày 2026-12-30, Phase 5 ngày 2026-12-31. Runner mặc định: Main Agent. Đường dẫn API tính từ `erp/erp-api/src/v2/`, web từ `erp/erp-web/src/v2/`.

### Phase 1: Database (erp-api)

- [x] **Task 1.1.1: Thêm `branch_no` vào entity chi nhánh**
  - **Phân hệ**: DB | **Ưu tiên**: P0 | **Plane**: `[account-dimensions] 1.1.1`
  - **Files**: `[MODIFY]` `core/platform/branches/entities/base-branch.entity.ts`, `core/platform/branches/contracts/branch.contract.ts`
  - **DoD**: cột nullable, có trong contract. **Verification**: `bunx tsc --noEmit`
- [x] **Task 1.1.2: Thêm cột chiều vào entity tài khoản**
  - **Phân hệ**: DB | **Ưu tiên**: P0
  - **Files**: `[MODIFY]` `core/data/chart-of-accounts/entities/base-chart-of-account.entity.ts`, `core/data/chart-of-accounts/contracts/chart-of-accounts-core.contract.ts`
  - **DoD**: 5 cột mới, quan hệ `baseAccount` khai báo `@ManyToOne`. **Verification**: `bunx tsc --noEmit`
- [x] **Task 1.1.3: Thêm `invoice_flag` dòng bút toán và `has_invoice` phiếu thu chi**
  - **Phân hệ**: DB | **Ưu tiên**: P0
  - **Files**: `[MODIFY]` `modules/journal-entries-finance/entities/journal-entry-line.entity.ts`, entity phiếu thu chi trong `modules/cashflow-vouchers-management/entities/`
  - **DoD**: hai cột nullable. **Verification**: `bunx tsc --noEmit`
- [x] **Task 1.1.4: Entity nhóm hàng và cột ghi đè trên mã hàng**
  - **Phân hệ**: DB | **Ưu tiên**: P1
  - **Files**: `[NEW]` `modules/items-garage/entities/garage-item-group.entity.ts`; `[MODIFY]` `modules/items-garage/entities/garage-item.entity.ts`
  - **DoD**: entity đăng ký trong module và data-source. **Verification**: `bunx tsc --noEmit`
- [x] **Task 1.2.1: Migration một file cho toàn bộ thay đổi schema**
  - **Phân hệ**: DB | **Ưu tiên**: P0
  - **Files**: `[NEW]` `erp/erp-api/src/migrations/20261220100000-account-dimensions.ts` + spec cùng tên (migration nằm ở `src/migrations`, không phải `src/v2/migrations`)
  - **DoD**: `up()` và `down()` đối xứng, index partial đúng như bảng Database Contract; xác nhận `SELECT current_database();` trước khi chạy. **Verification**: `bunx jest src/migrations/20261220100000-account-dimensions.spec.ts` (5/5 PASS), dry-run up/down trong transaction rollback, rồi `bun run migration:run` với `DATABASE_URL_TEST` (trỏ `erp_demo`, cùng DB với `DATABASE_URL`): Applied 1, Pending 0 ngày 2026-12-20

### Phase 2: API Backend (erp-api)

- [x] **Task 2.1.1: DTO chi nhánh nhận và trả `branchNo`**
  - **Files**: `[MODIFY]` `modules/branches-management/dto/create-erp-branch.dto.ts`, `dto/erp-branch-response.dto.ts` (và `helpers/erp-branch.mapper.ts`)
  - **DoD**: validate `^\d{2}$`. **Verification**: `bunx tsc --noEmit`
- [x] **Task 2.1.2: DTO tài khoản thêm `isSplit` và các field chiều ở response**
  - **Files**: `[MODIFY]` `modules/chart-of-accounts-management/dto/create-chart-of-account.dto.ts`, `dto/chart-of-account-response.dto.ts` (và `helpers/chart-of-account.mapper.ts`, `dto/query-chart-of-account.dto.ts`)
  - **DoD**: client không gửi được `baseAccountId`, `branchId`, `invoiceFlag`, `isPostable`. **Verification**: `bunx tsc --noEmit`
- [x] **Task 2.1.3: DTO phiếu thu chi thêm `hasInvoice`**
  - **Files**: `[MODIFY]` DTO create và response trong `modules/cashflow-vouchers-management/dto/`
  - **DoD**: optional boolean, map ra response. **Verification**: `bunx tsc --noEmit`
- [x] **Task 2.2.1: Chi nhánh: unique `branchNo`, khóa đổi khi đã có tài khoản con**
  - **Files**: `[MODIFY]` `core/platform/branches/services/abstract-branch-command.service.ts` + spec
  - **DoD**: trùng mã trả 409; đổi mã khi đã có con trả 409. **Verification**: `bunx jest src/v2/core/platform/branches/services/abstract-branch-command.service.spec.ts`
- [x] **Task 2.2.2: Helper thuần ghép mã và liệt kê tài khoản con cần sinh**
  - **Files**: `[NEW]` `core/data/chart-of-accounts/helpers/account-dimension.helper.ts` + spec
  - **DoD**: `buildChildCode(base, branchNo, flag)`, `planChildren(leaves, branches, existing)`; không sinh trùng; mã dài quá 50 ký tự báo lỗi. **Verification**: `bunx jest src/v2/core/data/chart-of-accounts/helpers/account-dimension.helper.spec.ts`
- [x] **Task 2.2.3: Service sinh tài khoản con**
  - **Files**: `[NEW]` `modules/chart-of-accounts-management/services/chart-of-account-dimension.service.ts` + spec
  - **DoD**: transaction + khóa tài khoản mẹ; lá gốc chuyển `isPostable = false`; gọi mirror V1; chi nhánh thiếu `branchNo` trả 400. **Verification**: `bunx jest src/v2/modules/chart-of-accounts-management/services/chart-of-account-dimension.service.spec.ts`
- [x] **Task 2.2.4: Command service: bật, tắt `isSplit` và các chặn**
  - **Files**: `[MODIFY]` `modules/chart-of-accounts-management/services/chart-of-account-command.service.ts` + spec
  - **DoD**: không sửa tay mã, cha, chiều của tài khoản con; tắt `isSplit` chỉ khi con chưa có bút toán duyệt. **Verification**: `bunx jest --findRelatedTests src/v2/modules/chart-of-accounts-management/services/chart-of-account-command.service.ts`
- [x] **Task 2.3.1: Endpoint `generate-children` và filter `postableOnly`**
  - **Files**: `[MODIFY]` `modules/chart-of-accounts-management/controllers/chart-of-account.controller.ts`, `services/chart-of-account-query.service.ts`
  - **DoD**: controller mỏng, có `@RequirePermissions`, trả DTO. **Verification**: `bunx jest --findRelatedTests src/v2/modules/chart-of-accounts-management/controllers/chart-of-account.controller.ts`
- [x] **Task 2.4.1: Engine: `invoiceFlag` trên nguồn và dòng, fingerprint có điều kiện**
  - **Files**: `[MODIFY]` `core/flows/posting/contracts/posting-flow-core.contract.ts`, `core/flows/posting/engines/posting.engine.ts` + spec
  - **DoD**: dòng cấn công nợ luôn flag 1, dòng quy tắc theo `source.invoiceFlag`; fingerprint chỉ thêm chi nhánh và flag khi nguồn mang `dimensionKey`. **Verification**: `bunx jest src/v2/core/flows/posting/engines/posting.engine.spec.ts`
- [x] **Task 2.4.2: Resolver thuần đổi tài khoản gốc sang tài khoản con**
  - **Files**: `[NEW]` `core/flows/posting/engines/posting-dimension.resolver.ts` + spec
  - **DoD**: nhận dòng đã có `branchId` và bảng tra `(gốc, chi nhánh, flag) → con`; tài khoản không tách giữ nguyên; thiếu con trả cảnh báo `CHILD_ACCOUNT_MISSING`. **Verification**: `bunx jest src/v2/core/flows/posting/engines/posting-dimension.resolver.spec.ts`
- [x] **Task 2.4.3: Gắn resolver vào lệnh ghi bút toán và chặn duyệt khi còn cảnh báo**
  - **Files**: `[MODIFY]` `modules/journal-entries-finance/services/journal-entry-command.service.ts` (đang 432 dòng, ngưỡng 500: phần tra bảng tách ra `[NEW]` `services/journal-dimension-lookup.service.ts`) + spec
  - **DoD**: resolver chạy sau `splitLinesByBranch` ở cả ba chỗ; sửa tay từ chối tài khoản `isPostable = false`; lưu `invoice_flag` trên dòng. **Verification**: `bunx jest --findRelatedTests src/v2/modules/journal-entries-finance/services/journal-entry-command.service.ts`
- [x] **Task 2.4.4: Adapter hóa đơn gán `invoiceFlag = 1`**
  - **Files**: `[MODIFY]` `modules/posting-flow-finance/adapters/invoice-posting-source.adapter.ts`, `helpers/posting-source.mapper.ts` + spec
  - **DoD**: nguồn hóa đơn luôn flag 1 và có `dimensionKey`. **Verification**: `bunx jest --findRelatedTests src/v2/modules/posting-flow-finance/adapters/invoice-posting-source.adapter.ts`
- [x] **Task 2.4.5: Adapter thu chi đọc `has_invoice`**
  - **Files**: `[MODIFY]` `modules/posting-flow-finance/adapters/cashflow-posting-source.adapter.ts`, `modules/cashflow-vouchers-management/services/cashflow-posting.service.ts` + spec
  - **DoD**: `null` giữ `null` (resolver báo thiếu khi dính tài khoản tách). **Verification**: `bunx jest --findRelatedTests src/v2/modules/posting-flow-finance/adapters/cashflow-posting-source.adapter.ts`
- [x] **Task 2.4.6: Response bút toán trả `invoiceFlag` và nhãn cảnh báo mới**
  - **Files**: `[MODIFY]` `modules/journal-entries-finance/dto/journal-entry-response.dto.ts`, `helpers/journal-entry.mapper.ts`
  - **DoD**: không trả entity. **Verification**: `bunx tsc --noEmit`
- [x] **Task 2.5.1: DTO và service CRUD nhóm hàng**
  - **Files**: `[NEW]` `modules/items-garage/dto/garage-item-group.dto.ts`, `services/garage-item-group.service.ts` + spec
  - **DoD**: tài khoản chọn phải tồn tại; xóa mềm; chặn xóa nhóm còn mã hàng. **Verification**: `bunx jest src/v2/modules/items-garage/services/garage-item-group.service.spec.ts`
- [x] **Task 2.5.2: Resolver tài khoản hiệu lực của mã hàng**
  - **Files**: `[NEW]` `modules/items-garage/helpers/garage-item-account.resolver.ts` + spec; `[MODIFY]` `helpers/garage-item.mapper.ts`
  - **DoD**: ghi đè trước, nhóm sau, không có thì `null`; response có `effectiveAccounts`. **Verification**: `bunx jest src/v2/modules/items-garage/helpers/garage-item-account.resolver.spec.ts`
- [x] **Task 2.5.3: Controller nhóm hàng và field ghi đè trên mã hàng**
  - **Files**: `[NEW]` `modules/items-garage/controllers/garage-item-group.controller.ts`; `[MODIFY]` `dto/create-garage-item.dto.ts` (và `items-garage.module.ts`)
  - **DoD**: route `api/v2/items-garage/groups`, có `@RequirePermissions`. **Verification**: `bunx jest --findRelatedTests src/v2/modules/items-garage/controllers/garage-item-group.controller.ts`

### Phase 3: Web, API client và bảng (erp-web)

- [x] **Task 3.1.1: DTO và domain tài khoản thêm field chiều**
  - **Files**: `[MODIFY]` `core/chart-of-accounts/api/dtos/chartAccount.dto.ts`, `core/chart-of-accounts/domain/chartAccount.ts`. **Verification**: `bunx tsc --noEmit`
- [x] **Task 3.1.2: API và mutation `generateChildren`**
  - **Files**: `[MODIFY]` `core/chart-of-accounts/api/chartAccountsApi.ts`, `api/mutations/useChartAccountMutations.ts` + test
  - **DoD**: thành công thì invalidate list. **Verification**: `bunx vitest run src/v2/core/chart-of-accounts/api/mutations/useChartAccountMutations.test.ts`
- [x] **Task 3.1.3: API client nhóm hàng và field tài khoản của mã hàng**
  - **Files**: `[NEW]` file API nhóm hàng trong `modules/items-garage/api/`; `[MODIFY]` DTO mã hàng cùng thư mục. **Verification**: `bunx tsc --noEmit`
- [x] **Task 3.2.1: Bảng tài khoản thêm cột chi nhánh, hóa đơn, trạng thái tách**
  - **Files**: `[MODIFY]` `core/chart-of-accounts/components/organisms/chart-account-table/ChartAccountTable.columns.tsx` + test, `chartOfAccounts.locale.ts`
  - **DoD**: nhãn qua `t()` VI/EN, không dùng `blue-*`. **Verification**: `bunx vitest run src/v2/core/chart-of-accounts/components/organisms/chart-account-table/ChartAccountTable.columns.test.tsx`
- [x] **Task 3.2.2: Dòng bút toán hiển thị chi nhánh, Y và cảnh báo thiếu tài khoản con**
  - **Files**: `[MODIFY]` component dòng bút toán trong `core/journal-entries/` (1–2 file) + test. **Verification**: `bunx vitest related <file> --run`

### Phase 4: Web, drawer và form (erp-web)

- [x] **Task 4.1.1: Form tài khoản: công tắc tách, khóa field của tài khoản con**
  - **Files**: `[MODIFY]` `core/chart-of-accounts/components/organisms/chart-account-form/ChartAccountFormSections.tsx` + test, `domain/chartAccountRules.ts`
  - **Verification**: `bunx vitest run src/v2/core/chart-of-accounts/components/organisms/chart-account-form/ChartAccountFormSections.test.tsx`
- [x] **Task 4.1.2: Drawer tài khoản: nút "Sinh tài khoản con" có modal xác nhận**
  - **Files**: `[MODIFY]` `core/chart-of-accounts/drawers/ChartAccountDrawer.tsx`, `ChartAccountDrawer.hook.ts` + test
  - **DoD**: hiện số tài khoản tạo mới và bỏ qua. **Verification**: `bunx vitest run src/v2/core/chart-of-accounts/drawers/ChartAccountDrawer.hook.test.tsx`
- [x] **Task 4.1.3: Ô mã số chi nhánh trên form chi nhánh**
  - **Files**: `[MODIFY]` form chi nhánh V2 hiện có (xác định file ở bước thực thi, 1–2 file) + test. **Verification**: `bunx vitest related <file> --run`
- [x] **Task 4.1.4: Lựa chọn Có / Không hóa đơn trên drawer phiếu thu chi V2**
  - **Files**: `[MODIFY]` form section của `core/cashflow-vouchers/` (1–2 file) + test
  - **DoD**: option lấy từ enum + map nhãn. **Verification**: `bunx vitest related <file> --run`
- [x] **Task 4.2.1: Màn nhóm hàng (bảng + drawer) theo `/standardize-table` và `/standardize-drawer`**
  - **Files**: `[NEW]` page và drawer trong `modules/items-garage/` (tách file dưới 180 dòng)
  - **Verification**: `bunx vitest related <file> --run`
- [x] **Task 4.2.2: Drawer mã hàng: chọn nhóm và 3 tài khoản ghi đè, hiện tài khoản hiệu lực**
  - **Files**: `[MODIFY]` form mã hàng trong `modules/items-garage/components/` + test. **Verification**: `bunx vitest related <file> --run`

### Phase 5: QC và đồng bộ tri thức

- [x] **Task 5.1.1: Smoke API luồng tách tài khoản và hạch toán**
  - **Files**: `[NEW]` `erp/erp-api/test/smoke/account-dimensions.smoke.mjs`
  - **DoD**: trên DB test (xác nhận `current_database()`, không phải production): đặt `branchNo`, bật tách, sinh con, đồng bộ một hóa đơn PQ và một phiếu thu không hóa đơn, kiểm tài khoản con trên dòng bút toán. **Verification**: chạy theo skill `erp-e2e-api-smoke`
- [x] **Task 5.2.1: E2E web bằng tài khoản `ai-test-*`**
  - **DoD**: bật tách 156 trên UI, thấy `1561011`; mở bút toán thấy chi nhánh và Y. **Verification**: skill `erp-e2e-playwright`
- [x] **Task 5.3.1: Cập nhật Module Skill và AFFiNE**
  - **Files**: `[MODIFY]` SKILL của `settings-accounts`, `branches-core`, `posting-flow-finance`, `posting-rules-finance`, `journal-entries-finance`, `items-garage` (api và web)
  - **DoD**: chạy `/sync-agents`, `validate-agent-system.sh` đạt. AFFiNE chưa có note về tài khoản kế toán: ghi rõ trong báo cáo, cập nhật `[ERP] erp-structure-standards` nếu chạm chuẩn chung.
- [ ] **Task 5.4.1: Final Gate hai repo**
  - **DoD**: commit trong từng repo con → `git pull --rebase github-industries erp-master` → push → CI xanh trên commit cuối. Chỉ commit và push khi anh yêu cầu.

## Verification tổng

1. Spec thu hẹp từng task (bảng trên), không chạy full jest/vitest ở task nhỏ.
2. Migration: chạy trên DB test sau khi xác nhận `SELECT current_database();`, kiểm `\d` các bảng và thử `migration:revert`.
3. Smoke API 5.1.1 và E2E web 5.2.1 trên môi trường local (API theo `PORT` trong `.env`).
4. Đối chiếu DB sau smoke: `select account_code, base_account_id, branch_id, invoice_flag from chart_of_accounts_management where base_account_id is not null` và dòng bút toán có `invoice_flag`.
5. CI GitHub xanh ở cả `erp-api` và `erp-web`.

## 📝 Ghi chú thực thi (lệch so với thiết kế ban đầu)

- **Response tài khoản** trả `branchId`, không trả object `branch`; web tự map tên chi nhánh từ danh sách chi nhánh.
- **Bật tách** (`PATCH isSplit = true`) chỉ đặt cờ trên tài khoản được chọn. `generate-children` mới sinh con cho mọi lá bên dưới × chi nhánh có `branchNo` × Y, và đóng lá gốc (`isSplit = true`, `isPostable = false`). Chi nhánh đang hoạt động mà thiếu `branchNo` thì trả 400 kèm mã chi nhánh.
- **Tắt tách** chỉ khi tài khoản con chưa có bút toán `POSTED`: con chuyển `isActive = false`, lá gốc hạch toán thẳng lại. Bật lại rồi sinh con thì con cũ (đã ngừng hoặc đã xóa mềm, đúng mã) được bật lại, không sinh trùng.
- **Fingerprint**: không dùng `dimensionKey` trên nguồn. Luồng tự biết bút toán dính tài khoản tách qua `PostingDefaults.splitAccountIds`; khi dính thì fingerprint thêm chi nhánh và cờ hóa đơn. So sánh "nguồn đổi" chấp nhận cả hai dạng fingerprint, nên bật hoặc tắt tách không làm bút toán đã ghi sổ thành lệch nguồn.
- **Chặn duyệt**: bút toán còn dòng ở tài khoản đã tách bị từ chối với mã `CHILD_ACCOUNT_MISSING` (issue của flow) và mang cảnh báo cùng tên trong `warnings`.
- **Đổi chi nhánh chứng từ** (`reallocate`): dòng về tài khoản gốc, chia lại, rồi chọn lại tài khoản con theo chi nhánh mới. Áp cả bút toán đã ghi sổ, giống hành vi chia lại chi nhánh sẵn có.
- **Nhập tay**: từ chối tài khoản đã tách; chọn tài khoản con thì dòng nhận chi nhánh và cờ của tài khoản con, sai chi nhánh trả 400.
- **Phần cấn hóa đơn của phiếu thu chi** luôn Y = 1 (`PostingSettlement.invoiceFlag` mặc định 1).
- **Bút toán chờ duyệt cũ**: lần đồng bộ đầu sau khi triển khai sẽ ghi lại dòng để thêm `invoice_flag` (hóa đơn = 1), đếm vào `updated`.
- **Nhóm hàng**: route `api/v2/items-garage/groups`, controller đăng ký trước controller mã hàng. Tài khoản của nhóm và ghi đè trên mã hàng phải là tài khoản gốc (từ chối tài khoản con). Đổi mã hoặc xóa nhóm bị chặn khi còn mã hàng. Nhóm ngừng dùng không còn cấp tài khoản.
- **Util chung**: `src/common/utils/money-split.util.ts` giữ thêm `invoiceFlag` khi chia dòng (không đổi hành vi cũ).

### Ghi chú thực thi Phase 3–5 (2026-12-20)

- Route chi nhánh thực tế là `/api/v2/branches`. Form chi nhánh còn ở V1 (`erp-web/src/modules/branches`), nên ô mã số chi nhánh thêm vào `BranchFormDrawer.tsx` (chuỗi hiển thị viết thẳng như phần còn lại của file V1); test `branchNo.helper.test.ts` nằm ngoài include của vitest, chạy bằng `bun test`.
- Màn nhóm hàng là tab `groups` của `/garage-items` (bảng client + drawer), không tạo trang riêng.
- Dòng bút toán: khối chỉ đọc "Chi nhánh và hóa đơn theo dòng" dưới editor; editor dùng chung không đổi.
- Sinh tài khoản con không truyền `branchIds` đòi mọi chi nhánh đang hoạt động có mã số. Trên `erp_demo` ba chi nhánh PQ, ĐT, LVL chưa có mã số nên nút trên UI trả 400 kèm lý do cho tới khi anh nhập mã số.
- Smoke 5.1.1 và E2E 5.2.1 chạy trên cây tài khoản và chi nhánh tạm, không bật tách 156 thật và không đặt mã số cho chi nhánh thật (đó là thao tác của kế toán). Vì vậy chặng "hóa đơn PQ vào tài khoản con" chưa kiểm trên API đang chạy, mới có unit spec.
- Kết quả: smoke API 31/31 PASS, E2E web 11/11 PASS (DB `erp_demo`, dữ liệu tạm đã dọn); erp-web `check:ci` sạch, `bun run test` 1387 file / 6465 test PASS; erp-api jest toàn repo 7833 PASS (trước Phase 3), `check:ci` sạch.

## ⏸️ Session Checkpoint

- **Active Task**: `5.4.1` (Final Gate)
- **Tiến độ chi tiết**: Phase 1–4 và Task 5.1.1, 5.2.1, 5.3.1 xong. Chưa commit ở cả hai repo.
- **Hành động tiếp theo khi Resume**: chờ anh yêu cầu commit và push (`erp-api` trước, `erp-web` sau), theo dõi CI. Việc của kế toán sau deploy: nhập mã số chi nhánh, bật tách 156/131/331/511/632, sinh tài khoản con, chọn Có/Không hóa đơn cho phiếu thu chi cũ.
