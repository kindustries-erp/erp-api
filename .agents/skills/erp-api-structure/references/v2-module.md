
# Kỹ Năng API v2 Refactor (`erp-api`)

Workflow đầy đủ: [`../../../workflows/erp-api-structure.md`](../../../workflows/erp-api-structure.md). Skill này là checklist và quy ước để thực thi workflow.

## 0. Vị trí

Kiến trúc API V2 được tổ chức phân cấp tương tự Web V2 (`erp-web/src/v2/`):
- **Lõi (base để kế thừa)**: Nằm trong `src/v2/core/<tầng>/<họ>/` (mục 0c). Chỉ chứa entity trừu tượng, service trừu tượng, type, helper thuần, manifest và barrel. Không có `@Entity`, `@Controller`, job `@Cron` hay bảng DB. Ví dụ `src/v2/core/platform/notifications/` (base `BaseNotificationEntity`, `AbstractNotificationQueryService`, `AbstractNotificationCommandService`).
- **Module (mọi thứ cụ thể)**: Nằm trong `src/v2/modules/<module-name>/`. Chứa entity `@Entity`, service kế thừa base, job, controller, DTO, mapper, facade và module Nest. Ví dụ `src/v2/modules/notifications-inbox/` (bảng `notifications_inbox`).
- Lõi cũ còn vi phạm (`[LEGACY-CORE]`) được liệt kê ở `LEGACY_CORE_ALLOWLIST` trong `plop-helpers/apiCoreLayout.test.mjs`. Chuyển từng họ khi có lệnh riêng.
- Generator `api-core` sinh lõi base-only: entity và engine abstract, không module Nest, không provider. Module mỏng (`api-thin-module`, `api-workflow-module`) không import module lõi cho họ mới.
- Tách biệt hoàn toàn khỏi các module V1 legacy (`src/<module>-core/`). Import trong module dùng alias `@/` (`@/common`, `@/auth`, `@/rbac-core`, `@/v2/core/...`). Generator `api-module-v2` và `api-voucher-v2` tự sinh đúng vị trí `src/v2/modules/...` và wiring `./v2/modules/...`.

## 0a. Quy ước đặt tên thư mục v2

- **Lõi** `src/v2/core/<tầng>/<họ>/`: tên không có hậu tố `-core` hay `-flow` (tầng đã nói vai trò). Generator `api-core` hỏi tầng và từ chối tên có hậu tố `-core`. Tên class (`Base<Entity>...`, `Abstract<Họ>FlowService`) và tên file service giữ theo phần gốc.
- **Module** `src/v2/modules/<gốc>-<biến thể>/`: biến thể đặt ở hậu tố, ví dụ `procurement-orders-garage`, `procurement-orders-erp`, `invoices-finance`. Không dùng tiền tố `erp-`, `garage-`, `finance-`. `rbac` là tên miền (quản trị quyền), không phải tiền tố biến thể, nên module quản trị role là `rbac-roles`. Module không có biến thể (`business-partners-management`, `purchase-orders`) giữ nguyên.
- **Route = `api/v2/<tên thư mục module>`**: `@Controller('api/v2/<tên-module>')` là một chuỗi duy nhất, không alias `api/v1`, không đoạn thừa trùng tên module (ví dụ `rbac-roles` dùng `/api/v2/rbac-roles/:id`, không phải `/api/v2/rbac-roles/roles/:id`). Đổi tên thư mục thì đổi route cùng đợt, web (V1 và V2), smoke và E2E sửa theo. Route tĩnh (`column-options`, `collections`, `next-code`) khai báo trước `:id`.
- **Hợp đồng không đổi khi đổi tên thư mục**: `permissionPattern` và `ErpResource`, tên bảng (`@Entity`), tên class và symbol trong barrel. Khi triển khai module đã có, truyền tường minh `tableNameInput`, `routePathInput`, `permissionResourceInput` cho generator; không để generator suy ra từ tên thư mục.
- **Tên bảng (bảng tạo mới)** theo mục 0b. Không đổi tên bảng đang có.
- Generator `api-voucher-v2` vẫn chuẩn hóa tên module thành `<gốc>-core`. Module đổi tên theo quy ước trên không đi qua generator này; khi tạo module mới theo quy ước suffix, đặt tên theo `<gốc>-<biến thể>` và kiểm tra lại `moduleName`/`moduleBase` sinh ra.

## 0b. Quy tắc đặt tên bảng (v2)

- Dạng chuẩn: `<gốc>_<hậu tố>`, snake_case, **không** prefix `erp_` (ví dụ `notifications_inbox`, `goods_receipts_garage`).
- Bảng thuộc module, đặt theo tên module: module `notifications-inbox` có bảng `notifications_inbox`. Module: hậu tố biến thể (`_garage`, `_erp`, `_finance`, `_inbox`); không biến thể thì `<gốc>`.
- Lõi không có bảng nên không dùng hậu tố `_core` cho bảng mới.
- Dòng chứng từ: `<header>_lines` (hoặc `<header>_lines_<hậu tố>` khi header có hậu tố).
- Bảng đang có (`erp_*`, `core_*`, `*_garage` cũ) giữ nguyên. Đổi tên là task migration riêng, cần lệnh của người dùng.
- **Đã bỏ `erp_` cho bảng V2 (2026-12-22, KINDU-5269)**, migration `20261222100000-drop-erp-prefix-v2-tables`:

  | Cũ | Mới |
  | :--- | :--- |
  | `erp_business_partners` | `business_partners_management` (+ view `erp_business_partners` cho SQL V1) |
  | `erp_approval_events`, `erp_approval_settings` | `approval_events_management`, `approval_settings_management` |
  | `erp_proc_orders`, `erp_proc_order_lines`, `erp_proc_order_acceptances` | `proc_orders_erp`, `proc_order_lines_erp`, `proc_order_acceptances_erp` |
  | `erp_proc_requests`, `erp_proc_request_lines` | `proc_requests_erp`, `proc_request_lines_erp` |

  - View `erp_business_partners` (`SELECT *`, ghi được) chỉ để SQL V1 chạy tiếp; code V2 dùng tên mới. View chặn `ALTER COLUMN TYPE` trên `business_partners_management`: migration đổi kiểu cột phải bỏ view rồi tạo lại. Bỏ hẳn view khi tắt V1.
  - Bảng V1 mà V2 còn đọc (`erp_invoices`, `erp_bank_transactions`, `erp_attachments`, `erp_journal_entries`, `erp_chart_of_accounts`, `erp_module_*`...) giữ tên tới khi tắt V1.
- **Tên ký hiệu V2 không có tiền tố `Erp`/`ERP_`** (file `erp-*`, class, hằng export). Ngoại lệ: enum quyền `ErpAction`, `ErpResource`; hậu tố biến thể `-erp`/`_erp`/`*ErpModule`; giá trị header `x-erp-branch-id`. Decorator chi nhánh là `@CurrentBranchId()` (`parseBranchHeader`, `BRANCH_HEADER`); không đặt `BranchId` vì V1 `kgara-api-core` đã có decorator cùng tên đọc header khác. `src/v2/v2-naming.spec.ts` chặn tái phạm (file, export, `@Entity('erp_*')`, 8 tên bảng cũ).
- Generator truyền `tableNameInput` tường minh. Mặc định của plop là tên module, không có `_core`.
- **Tên không lấy từ lõi**: lõi chỉ là base để kế thừa. Không dùng `base_`, `core_` hay tên lõi trong tên bảng, module, entity cụ thể; quan hệ kế thừa thể hiện bằng `extends` và ghi trong `SKILL.md` module.
- **Quy ước tên**: code và response API camelCase; cột DB snake_case qua `@Column({ name })`.
- **Đánh giá use case đa ngành** trước khi tạo lõi/module: liệt kê ≥3 use case (không bó trong ERP), mỗi field hỏi "mọi use case cần không" (cần → lõi, một ngành → module, phát sinh sau → `extra_data`), ghi bảng `use case → field` vào `SKILL.md` của lõi. Chỉ có một use case thì dừng và hỏi người dùng.

## 0c. Bốn tầng core và vai module (2026-12-19)

Import có dạng `@/v2/core/<tầng>/<tên>`. Bảng đầy đủ nằm ở `tier` trong `core.manifest.json` của từng lõi.

| Tầng | `style` | Chứa gì | Được import |
| :--- | :--- | :--- | :--- |
| `platform` | `platform` | hạ tầng: base, auth, rbac, audit, branches, users, file-attachments, notifications, scheduler, table-preferences, flow-events, flow-idempotency | `platform` |
| `engines` | `engine` | công cụ không gắn một họ dữ liệu: reconciliation, approval, link-override, document-graph, xlsx, spreadsheet, einvoice-gdt, ai-hub, export-jobs | `platform`, `engines` |
| `data` | `data` | khung dữ liệu gốc của một họ: invoices, cashflow-vouchers, cases, goods-receipts, ... | `platform`, `engines`, `data` |
| `flows` | `flow` | khung luồng nghiệp vụ: base, netoff, debts, cashflow-links, posting, procurement, inventory-movements | `platform`, `engines`, `data`, `flows/base` |

- Core chỉ import `@/v2/core/**`, `@/common/**` và thư viện ngoài; không import module hay V1, không chứa tên module.
- Manifest: `tier` là tầng, `style` theo bảng trên, `serviceKind` (`engine`, `abstract-services`, `orchestrator`) là kiểu service để plop chọn template. `layer` vẫn là `api` hoặc `web`.

Vai module đọc từ tên:
- `*-process-*`: điều phối tổng, ghép nhiều module (ví dụ `procurement-process-garage`). Chỉ module giữ route HTTP được import. Process không import ngược module đó, trừ entity và type (`entities/`, `contracts/`, `*.types.ts`).
- `*-flow-*`: một nghiệp vụ, có sổ riêng (`netoff-flow-finance`, `posting-flow-finance`, `cashflow-links-flow-finance`). Không import module `-flow-` khác, trừ mảnh SQL chỉ đọc `helpers/*.sql.ts`. Muốn ghép thì đi qua process, muốn phản ứng thì nghe event.
- Còn lại là module dữ liệu; được cài flow core cho sổ của chính nó (ví dụ `cashflow-garage` cài `flows/debts`).

- Đối chiếu bằng file (2026-12-21, KINDU-5193): phần chung nằm ở `engines/reconciliation`. Module kế thừa `BaseReconciliationBatchEntity` cho bảng `reconciliation_batches_<biến thể>`, cùng các lớp `AbstractReconciliationBatchService` (lock, discard, discardSiblings, markApplied, markReverted, createRevert), `AbstractReconciliationFileService` (file qua `ReconciliationAttachmentPort`; adapter `ReconciliationAttachmentAdapter` ở `file-attachments-management`; module chỉ cài `buildResult`), `AbstractReconciliationQueryService` (lịch sử không select `changes`, đếm ở `change_count`/`applied_count`) và `BaseReconciliationFileOwnerPolicy` (2 file mỗi lô). Engine không được import `flows`, nên lệnh ghi (`AbstractFlow`, `FlowResult`) nằm ở service apply của module và truyền `manager` của transaction vào core. Mẫu: `netoff-flow-finance` (`ReconciliationFinance*`) và `cashflow-garage/reconciliation` (`ReconciliationGarage*`).

`src/v2/v2-layer-boundary.spec.ts` kiểm các luật trên, không có allowlist. Dời hoặc đổi tên lõi hàng loạt: sửa bảng trong `scripts/move-v2-cores.lib.ts` rồi chạy `bun .agents/skills/erp-api-structure/scripts/move-v2-cores.ts --dry-run`, xem báo cáo, sau đó `--apply`.

## 0d. Hợp đồng lệnh ghi của flow (`FlowResult`, 2026-12-19)

Áp cho mọi lệnh ghi đi qua `core/flows`: cấn trừ, liên kết, hạch toán, phiếu thu chi và phân bổ garage, nhập hàng.

- **Request**: bắt buộc header `Idempotency-Key` (tối đa 100 ký tự, thiếu thì 400), đọc bằng `@IdempotencyKey()`. DTO kế thừa `FlowCommandDto` (`dryRun?`, `note?`), đổi sang `FlowCommandMeta` bằng `toFlowMeta`; lệnh nội bộ không qua HTTP dùng `internalFlowMeta`. Không làm route `/preview`: gửi `dryRun: true`.
- **Response**: `FlowResult { operation, dryRun, replayed, data, balances, issues }`. `balances` là số dư chứng từ bị ảnh hưởng `{ ref, total, used, adding, remaining }`; chứng từ tham chiếu bằng `DocumentRef { type, id, code }`.
- **Lỗi nghiệp vụ**: `issues.push(issue(code, message))` trong `work`; có `error` thì rollback và trả 400 `{ message, issues }`. Cảnh báo dùng `severity: 'warning'`, vẫn ghi. Chạy thử trả 200 kèm `issues` để màn hình hiện được cả số dư lẫn lỗi.
- **Chống ghi trùng**: cùng khóa, cùng nội dung thì trả kết quả đã lưu với `replayed: true`. Cùng khóa nhưng khác nội dung, ghi chú hoặc người gửi thì 409. Khóa lưu ở `idempotency_keys_flow`, cùng transaction với lệnh.
- **Service**: kế thừa `AbstractFlow` (`flows/base`), gọi `run({ operation, meta, payload }, work)`; bước nằm trong transaction của lệnh khác gọi `runWithin(context, work)`. Không tự viết transaction kèm phát event.
- **Động từ**: `apply` ghi, `reverse` đảo dòng sổ (chỉ thêm dòng), `cancel` hủy chứng từ, `discard` bỏ nháp hoặc bỏ lô.
- **Hạch toán qua event**: module ghi xong thì phát `DOCUMENT_CHANGED { scope, ids, actorId }` qua `FlowEventBus` (`platform/flow-events`); `posting-flow-finance` nghe và dựng lại bút toán **đã có**, không tạo mới. Không gọi thẳng `PostingFlowService`.
- **Web**: gọi qua `flowRequest`, hiện bằng `V2FlowIssues` và `V2FlowBalances` (skill web `erp-ui-structure`, `references/v2-migration.md` mục 3).

## 1. Quy ước v2

| Lớp | File | Quy tắc |
| :--- | :--- | :--- |
| Entity | `entities/*.entity.ts` | Kế thừa chuỗi base trong `src/v2/core/platform/base` (xem mục 1b). Cột snake_case qua `name:`; cờ `isDeleted` (không dùng `DeleteDateColumn`) |
| DTO vào | `dto/create-*.dto.ts`, `update-*` (PartialType), `query-*` (PaginationDto) | class-validator + Swagger |
| DTO ra | `dto/*-response.dto.ts` | Không trả entity ra ngoài module |
| Mapper | `helpers/*.mapper.ts` | Hàm thuần. Hai chiều: entity→response, DTO→entity (bỏ `undefined`) |
| Đọc | `services/*-query.service.ts` | Chỉ đọc, lọc `isDeleted = false` |
| Ghi | `services/*-command.service.ts` | create / update / softDelete / hardDelete (có điều kiện, xem `erp-api-structure` Phần B mục "Chính sách xóa") |
| Facade | `<module>.service.ts` | Điều phối, `NotFoundException`, luôn trả response DTO |
| Controller | `controllers/*.controller.ts` | `@RequirePermissions({ resource: ErpResource.X, action: ErpAction.READ\|CREATE\|UPDATE\|DELETE\|PURGE })`; xóa cứng dùng `PURGE` và route `:id/permanent` |

Enum quyền: `src/v2/core/platform/rbac/enums/erp-action.enum.ts` (`ErpAction`), `src/v2/core/platform/rbac/enums/erp-resource.enum.ts` (`ErpResource`), xuất qua `@/v2/core/platform/rbac`. Không dùng chuỗi literal cho quyền.

## 1b. Chuỗi base chung và `extraData`

Lõi `src/v2/core/platform/base` (barrel `@/v2/core/platform/base`) là chuỗi entity nền dùng chung. Mỗi lớp thêm đúng một nhóm cột:

| Lớp | Cột thêm | Dùng cho |
| :--- | :--- | :--- |
| `CoreBaseEntity` | `id` (uuid), `extra_data` (jsonb, mặc định `{}`) | danh mục, dòng không có timestamp, lõi không xóa mềm |
| `CoreAuditedEntity` | `created_at`, `updated_at` (timestamptz) | dòng chứng từ |
| `CoreSoftDeletableEntity` | `is_deleted` (có `@Index`) | entity module v2 (plop `module-v2`) |
| `CoreHeaderEntity` | `status` (mặc định `DRAFT`), `created_by` | header chứng từ có vòng đời (plop `workflow-common`) |

- TypeORM 0.3: khi cột trùng tên, **cột của lớp cha thắng**. Entity legacy có cột `timestamp` (hóa đơn, dòng hóa đơn, chi nhánh, đối tác) chỉ kế thừa `CoreBaseEntity` và giữ khai báo riêng, không override.
- `extraData` là dữ liệu tùy biến để bổ sung field sau này mà không đổi cột cũ. Quy tắc:
  - DTO create/update khai báo bằng `@ExtraDataField()` (`platform/base/dto/extra-data.decorator.ts`); client cũ không gửi field vẫn hợp lệ.
  - Tạo: không gửi thì lưu `{}`.
  - Sửa header/danh mục: **merge cấp 1** qua `mergeExtraData` (`platform/base/helpers/extra-data.util.ts`); giá trị `null` xóa key; không gửi field thì giữ nguyên.
  - Dòng chứng từ được thay theo bộ nên ghi theo payload, không merge.
  - Giới hạn (`assertValidExtraData`, 400 khi vi phạm): object, tối đa 16 KB, sâu 5 cấp, key tối đa 64 ký tự, cấm `__proto__`, `constructor`, `prototype`.
  - Chặn ở hai lớp: `RejectUnsafeExtraDataPipe` (`platform/base/pipes`, đăng ký trong `main.ts` TRƯỚC ValidationPipe) kiểm body thô, vì ValidationPipe của Nest tự xóa key `__proto__` mà không báo lỗi; và service kiểm lại cho mọi caller không đi qua HTTP.
  - Logic kiểm và merge nằm ở lớp command/service, không ở controller. Response luôn trả `extraData` là object (không null).
- **Mẫu override cho module sync từ hệ ngoài** (chi tiết: workflow `erp-api-structure.md`, mục "Mẫu override"): cột hiện có là giá trị hiệu lực; thêm `source_snapshot` và `overrides` (jsonb). Projector luôn ghi snapshot, chỉ ghi cột hiệu lực khi field không nằm trong `overrides`; sửa ở v2 không ghi ngược nguồn; có endpoint về giá trị nguồn; `_deleted` cho xóa mềm dòng; nối dòng bằng `(account_key, external_id)`.
- Migration thêm cột: `ADD COLUMN IF NOT EXISTS "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb` kèm `CHECK (jsonb_typeof("extra_data") = 'object')`. Không đổi kiểu cột cũ.

## 2. Kiểu trường (`fieldSpec`)

| Kiểu | Cột TypeORM | DTO vào | Ghi chú |
| :--- | :--- | :--- | :--- |
| `string` | varchar(255) | `string` | Tham gia ô tìm kiếm chung |
| `text` | text | `string` | Tham gia ô tìm kiếm chung |
| `number` | integer | `number` | |
| `decimal` | numeric(18,2) | `number` | Entity giữ `string` (TypeORM); response ép `number` |
| `boolean` | boolean, default false | `boolean` | |
| `date` | timestamptz | `string` (ISO) | DTO→entity đổi thành `Date` |
| `status` | varchar(50), default `ACTIVE` | `string` ∈ `ACTIVE/INACTIVE` | Sửa danh sách giá trị thủ công nếu nghiệp vụ khác |

## 2b. Hợp đồng HTTP (đã chốt, khớp web v2)

| Endpoint | Response |
| :--- | :--- |
| `GET /` (list) | `{ items, pagination: { page, pageSize, total, totalPages, next, previous }, summaries?, extraData? }` (xem bullet dưới) |
| `GET /:id` | `{ message, data: ResponseDto }` |
| `POST /` | `{ message, data: ResponseDto }` |
| `PATCH /:id` | `{ message, data: ResponseDto }` |
| `DELETE /:id` (xóa mềm) | `{ message, data: ResponseDto }` |
| `GET /column-options` | `{ items: [{label, value}], total, next }` |

- **Lọc, sắp xếp, tổng** dùng helper chung `src/common/utils/table-query/` (`applyTableFilters`, `applyTableSort`, `findTableColumnOptions`, `computeTableSummaries`). Whitelist cột sinh từ fieldSpec (`TABLE_COLUMNS`), có cả key camelCase và snake_case. Kiểu cột quyết định toán tử hợp lệ: `text`/`status` (contains, equals, is_empty...), `number` (eq, gt, between...), `date` (eq, before, after, between). Toán tử sai kiểu bị bỏ qua.
- **`summaries` theo key (chuẩn mới, bắt buộc cho list có cột số)**: web gửi `summary_keys=key1,key2` (tối đa 10 key, CSV). Với mỗi key hợp lệ, API trả `{ total, pageSubtotal, cumulative }`: `total` = tổng toàn bộ dòng khớp bộ lọc, `pageSubtotal` = tổng trang hiện tại, `cumulative` = tổng từ dòng 1 đến hết trang hiện tại. Key ngoài whitelist hoặc rỗng trả `null` (không lỗi 400). Không có `summary_keys` thì `summaries = {}`.
- **Helper dùng chung duy nhất**: `applyListSummaries(qb, { columns, keys, page, pageSize, tieBreaker })` trong `src/common/utils/table-query/table-query.summary.ts`. Module KHÔNG tự viết SUM/subtotal. Whitelist cột là `SUMMARY_COLUMNS` của module (chỉ cột số, không lấy từ input người dùng). Query list phải `applyTableSort(..., tieBreaker)` với tie-breaker là id để subtotal khớp đúng các dòng hiển thị.
- **DTO**: response dùng `@ApiProperty(SUMMARIES_SWAGGER_SCHEMA)` và kiểu `Record<string, SummaryMetricDto | null>` (`src/common/dto/summary-metric.dto.ts`). Query DTO nhận `summary_keys` (`IsOptional`, `IsString`).
- **Phân trang trong object `pagination`** (chuẩn cho mọi list và column-options v2): dựng bằng `toPaginatedResult(items, page, pageSize, total, summaries, extraData?)` hoặc `toPagedList(items, page, pageSize, total, extraData?)` (`src/common/utils/paginated-result.ts`), `totalPages = max(1, ceil(total / pageSize))`, `next`/`previous` là số trang hoặc `null`. Không trả key phẳng `total`/`page`/`pageSize`/`totalPages` ở gốc. DTO list dùng `PaginationMetaDto` (`src/common/dto/pagination-meta.dto.ts`); column-options trả `{ items, pagination }` (`ColumnOptionsResponseDto`, dựng bằng `findTableColumnOptions` hoặc `emptyOptionsPage`).
- **`extraData` của list (tùy chọn)**: dữ liệu phụ của cả danh sách, không thuộc từng dòng (ví dụ `unreadCount` của thông báo), đặt trong `extraData: { ... }` ở gốc response, khai báo thành DTO riêng có `@ApiProperty`. Không thêm key phẳng mới ở gốc; list không có dữ liệu phụ thì không có key `extraData` (không trả `{}`). Khác với `extraData` của từng dòng ở mục 1b. Web đọc `res.extraData.<key>`. Gọi `computeTableSummaries` trước `.skip().take()`.
- **`DTO query`** kế thừa `TableQueryDto` (`src/common/dto/table-query.dto.ts`), gồm `column_filters`, `column_search`, `column_operators`, `date_ranges`, `date_from`, `date_to`, `sort`, `search`.
- **Route tĩnh** (`column-options`, và `next-code` khi module cần) đặt trước `:id`, nếu không `ParseUUIDPipe` trả 400.

## 3. Bẫy đã gặp (đã xử lý trong generator)

1. **Plop ghi đè dữ liệu bằng giá trị prompt rỗng.** Node-plop chỉ copy `data` của action khi key chưa có trong câu trả lời. Vì vậy prompt phải dùng hậu tố `Input` (`tableNameInput`, `moduleInput`, …) để không trùng key dữ liệu đã tính.
2. **`Object.assign` với `undefined` xóa dữ liệu cũ.** Mapper `to<Entity>EntityFields` đã lọc `undefined`. Không bỏ bước này.
3. **Import thừa làm lint lỗi** (`--max-warnings=0`). Generator tính import theo đúng decorator được dùng.
4. **Decimal nullable** trả `undefined`, không `Number(null)` (sẽ ra `0`).
5. **Handlebars escape** mặc định làm hỏng dấu `'` và `"`. Template dùng `{{{ }}}` cho đoạn code.
6. **`@Entity('')` hoặc `@Controller('')`** xuất hiện nếu bỏ qua mặc định. Đã có fallback trong `apiV2Data.mjs`.
7. **Envelope không đồng nhất (G1).** Facade trả `{ message, data }` cho bản ghi đơn, khớp web v2 và V1. Trước đây facade trả DTO phẳng nên module sinh ra không chạy được với web.
8. **Thiếu `totalPages` (G2)** đã được bổ sung ở facade.
9. **Bảng không lọc được (G3)** vì query service chỉ có `search`. Nay mọi toán tử và `date_ranges` đi qua helper chung.
10. **Summary row luôn 0 (G4).** Nay `summaries` được trả từ API.
11. **Trùng `ErpResource` (G5).** Generator bỏ qua chèn khi key hoặc value đã có trong `erp-resource.enum.ts` (`enumEntryExists`), nên module cũ có sẵn resource không bị lỗi tsc.
12. **Thứ tự route (G6)** xử lý như mục 2b.
13. **Mapper trả `null` (nullable).** Entity nullable (`string | null`) sinh mapper `?? undefined`, khớp response DTO optional. Trước đây tsc lỗi.

## 3b. Chuyển module cũ có sẵn entity/service (G7)

Generator không ghi đè file đã có (`plop add` lỗi). Trình tự đã dùng cho `business-partners-core`:

1. Lưu bản gốc của file cũ ra ngoài repo (scratchpad) để đối chiếu hợp đồng. Không để `*.legacy.ts` trong `src/` vì tsc sẽ lỗi.
2. Xóa các file cũ trùng tên với generator (`<module>.service.ts`, `<module>.module.ts`, `<module>.controller.ts`, spec của service). Giữ entity cũ.
3. Chạy generator với entity tên `ErpBusinessPartner` và `wire=false`.
4. Xóa entity do generator sinh (`entities/erp-*.entity.ts`), trỏ import về entity cũ (`entities/erp_*.entity.ts`). Tên class phải giữ nguyên, nếu không TypeORM đăng ký hai entity cùng tên.
5. Viết lại nghiệp vụ ở command/query/facade (mã tự sinh, kiểm tra trùng, normalize). Nghiệp vụ này nằm ngoài generator.
6. Xóa DTO cũ không còn dùng.

## 4. Checklist sau khi sinh

- [ ] `bunx prettier --write "src/v2/<module>-core/**/*.ts"`
- [ ] Nếu module có cột số: khai báo `SUMMARY_COLUMNS`, gọi `applyListSummaries` (không tự viết SUM), có tie-breaker id trong sort và `summaries` có trong response list. Test: `bunx jest src/common/utils/table-query/table-query.summary.spec.ts` và spec của service.
- [ ] Route là `api/v2/<tên thư mục module>`, chuỗi đơn, không trùng controller khác (`grep -rn "@Controller('api/v2/<tên-module>')" src`); route tĩnh trước `:id`
- [ ] List có dữ liệu phụ chung thì trả trong `extraData` (DTO riêng, `@ApiProperty`), không thêm key phẳng ở gốc
- [ ] `ErpResource` có entry mới (luôn được thêm bởi generator). Xác nhận seed quyền ở `rbac-core` không cần bước tay khác.
- [ ] `wire` đã nối đúng `app.module.ts` và `data-source.ts` (nếu chọn `true`). Nếu chọn `false`, phải nối tay.
- [ ] Nghiệp vụ thêm vào command/query service, kèm spec
- [ ] `bun run type:check`, `bunx jest src/v2/<module>-core --forceExit`, `bunx eslint` đều pass
- [ ] Module skill `.agents/skills/modules/<module>/SKILL.md` đã cập nhật (Knowledge-Sync)

## 4b. Generator Chứng Từ V2 (`api-voucher-v2`)

Dành cho các module dạng **Document - Detail Lines (Master-Detail / Voucher)** như: `garage-goods-receipts`, `garage-goods-issues`, `purchase-orders`, `sales-orders`, `inventory-adjustments`.

### Cách chạy
```bash
bunx plop api-voucher-v2
```

### Prompt yêu cầu:
1. `moduleInput`: Tên thư mục module (kebab-case, vd: `garage-goods-issues-core`).
2. `headerEntityInput`: Tên Entity Header chính (PascalCase, vd: `GarageGoodsIssue`).
3. `lineEntityInput`: Tên Entity Line chi tiết (mặc định `<Header>Line`, vd: `GarageGoodsIssueLine`).
4. `voucherPrefixInput`: Tiền tố mã chứng từ tự sinh theo ngày (vd: `GGI`, `GR`, `PO`).
5. `tableNameInput`: Tên bảng PostgreSQL Header (mặc định `<gốc>`; không prefix `erp_`, xem mục 0b).
6. `lineTableNameInput`: Tên bảng PostgreSQL Lines (mặc định `<header_table>_lines`).
7. `routePathInput`: Đường dẫn API (mặc định theo module).
8. `permissionResourceInput`: Tên RBAC resource snake_case.
9. `wireInput`: Nối tự động vào AppModule và DataSource (`true`/`false`).

### Cấu trúc sinh ra (tại `src/v2/modules/<module-name>/`):
- **Entities**: Header và Line kế thừa `BaseGoodsReceiptEntity` và `BaseGoodsReceiptLineEntity` từ `@/v2/core/data/goods-receipts/entities/`, tự động có sẵn các trường chuẩn chứng từ (`receiptNo`, `status`, `totalAmount`, timestamps, timestamps line, FK cascade).
- **DTOs**: Create, Update, Query, Response DTOs kế thừa trực tiếp từ `@/v2/core/data/goods-receipts/dto/`, loại bỏ mã lặp class-validator & Swagger annotations.
- **Helpers**: Mapper hai chiều Header + nested Lines (tự tính tổng dòng hàng).
- **Core Engine Integration**: Tự động kết nối `BaseVoucherEngineService` (`@/v2/core/data/goods-receipts`):
  - Sinh mã theo ngày (`PREFIX-YYYYMMDD-001`): `nextDocumentNo` trong transaction lưu, ngay trước `save`; số người dùng tự gõ thì lưu qua `saveWithTypedNo` để trùng trả 409. `generateDailyVoucherNo` không khóa, chỉ dùng cho API xem số dự kiến.
  - Kiểm tra trạng thái: `validateVoucherTransition` (`DRAFT` -> `POSTED` -> `CANCELLED`).
  - Xóa mềm: Chỉ cho phép xóa khi ở trạng thái `DRAFT`.
  - Transaction an toàn: Lưu cả Header và Lines trong một transaction.
- **Query service (contract hiện hành)**: lọc, sắp xếp, phân trang và tổng đi qua `src/common/utils/table-query/` (`applyTableFilters`, `applyTableSort(..., 'e.id')`, `applyListSummaries`). Tổng theo `summary_keys` dùng `SUMMARY_COLUMNS`, không tự viết SUM. Gợi ý cột dùng `findTableColumnOptions(qb, def, search, page, pageSize)`. Không dùng `computeTableSummaries`, `TableColumnConfig` hay `baseQb` (đã bỏ).
- **Mapper**: ngày trả về là `Date` (khớp `BaseGoodsReceiptResponseDto`), `receiptDate` nhận chuỗi từ DTO tạo và đổi sang `Date` khi ghi entity; response có `extraData` (`?? {}`).
- **Specs co-located**: Đầy đủ unit test cho Mapper, QueryService, CommandService, Facade, Controller (kèm RBAC verification test).
- **Sau khi sinh**: chạy `bunx prettier --write "src/v2/modules/<module>-core/**/*.ts"` (checklist mục 4), rồi `bunx tsc --noEmit`, `bunx jest src/v2/modules/<module>-core --forceExit`, `bunx eslint --max-warnings=0`.

---

## 5. Test generator

```bash
bun test plop-helpers
```

Các file trong `plop-helpers/` là hàm thuần: `apiV2Fields`, `apiV2Data`, `apiV2Files`, `apiV2Wiring`, `apiVoucherData`. Dùng `bun:test`. Jest của repo không chạy được ở đây vì `rootDir` là `src`.

`plop-helpers/apiVoucherData.test.mjs` là chốt chặn cho template `plop-templates/voucher-v2/`: mọi template phải nằm trong `voucherFileMap`, không chứa `computeTableSummaries`, `TableColumnConfig`, `baseQb`, và mọi import `@/…` phải tồn tại dưới `src/`. Nếu thêm helper mới vào `src/common/utils/table-query/`, cập nhật danh sách cấm khi cần.

## 5b. Trạng thái migrate (cập nhật mỗi lần migrate)

| Module V1 | Module V2 (`src/v2/`) | Trạng thái |
| :--- | :--- | :--- |
| `notifications-core` (v2, mới) | Lõi base `src/v2/core/platform/notifications/` (`BaseNotificationEntity`, abstract query/command service, types) & module `src/v2/modules/notifications-inbox/` (entity `NotificationInbox` bảng `notifications_inbox`, controller `/api/v2/notifications-inbox`, publisher, job `notifications-purge`). Bảng đổi từ `notifications_core` bằng migration `20261109150000`. | Đã v2 theo quy tắc base-trong-core, cụ thể-trong-module. |
| `business-partners-core` `[LEGACY-CORE]` | Lõi `src/v2/core/data/business-partners/` (entity `ErpBusinessPartner`, services, contracts, `core.manifest.json`) & module `src/v2/modules/business-partners-management/` (route `/api/v2/business-partners`, alias v1 `business-partners`) | Đã v2 chuẩn hóa 2 tầng Core & Module. Controller và route giữ nguyên 100%, UI không đổi. |
| `branches-core` | Lõi `src/v2/core/platform/branches/` (chỉ base: `BaseBranchEntity`, `BaseBranchExternalLinkEntity`, abstract query/command, `BranchReferencePort`) & module `src/v2/modules/branches-management/` (entity `branches_management`, service, controller, mapper, seed; route `/api/v2/branches`). | Đã đưa ra khỏi `[LEGACY-CORE]` (2026-11-18): bảng đổi tên từ `erp_branches`, có `is_deleted`, timestamptz, `DELETE` xóa mềm và 409 khi còn tham chiếu. Manifest `v2-core`, `module: null`. Còn ngoại lệ JWT-only, body không siết validator; xem module skill `branches-core`. |
| `link-override-core` (mới, 2026-11-23) | Lõi `src/v2/core/engines/link-override/` (base-only: helper, kiểu cột, DTO, `LinkSourcePort`, `BaseLinkOverrideEngine`, manifest `orchestrator`); pilot `procurement-requests-garage` (`branchName`). | Chưa có bảng/route riêng. Xem mục 5d. Chưa rollout sang module khác. |
| `document-graph` (2026-12-19) | Lõi `src/v2/core/engines/document-graph/`: module viết `DocumentGraphReader` (`root`, `expand`), gọi `DocumentGraphService.build(reader, rootId, userId)` để duyệt 3 chặng (mở theo chặng, 4 nút cùng lúc), che theo quyền và tổng hợp. | Module gọi phải kiểm quyền xem chứng từ gốc trước. Code V2 mới không gọi `document-traceability.service` (đọc bảng V1; `v2-legacy-tables-boundary.spec.ts` chặn). Đang dùng: module `document-graph-finance` (`FinanceGraphService`), phục vụ `cases-garage`, `invoices-finance`, `cashflow-vouchers-management`. |
| `erp-invoices-core` (lõi: list/get/create/update/bulk/soft-delete) | `src/v2/core/data/invoices/` (Core Foundation) & `src/v2/modules/invoices-finance/` (route `/api/v2/invoices`, chạy song song) | Đang migrate. Tách Core (Abstract entities, Engine tính toán dùng chung, DTOs) và Business Module `finance-invoices` (kế thừa Core, Controller V2, Query/Command). Entity `FinanceInvoice`, `FinanceInvoiceItem` trỏ cùng bảng `erp_invoices` / `erp_invoice_items`, không migration. |
| `purchase-orders-core` (v2, đã gỡ) | Không còn module/lõi v2 `purchase-orders`. Đã kiểm tra: không có caller nào (erp-web, erp-api, test, scripts) gọi `/api/v2/purchase-orders`. Khôi phục từ commit `5b1ec29` nếu cần. PO dùng v1: `src/purchase-orders-core/`, route `/api/v1/purchase-orders`. | Đã gỡ cùng đợt đổi tên. |
| `rbac-core` (kiểm quyền dùng chung + quản trị role) | Lõi `src/v2/core/platform/rbac/` (chỉ base, style `orchestrator`: `enums/` xuất qua `@/v2/core/platform/rbac`, helper `checkPermissionMatch`, hợp đồng `RbacPermissionGrant`, `RbacAccessService` abstract làm DI token); module `src/v2/modules/rbac-roles/` (entity `RbacRole`/`RbacPermission`/`RbacUserRole` ở bảng `rbac_roles`/`rbac_permissions`/`rbac_user_roles`, `TypeOrmRbacAccessService`, `@Global`; route vẫn `/api/v2/rbac-roles`, chung UI). Chuẩn hóa 2026-11-23 (đổi tên bảng bằng migration `20261123110000`). | Hợp đồng HTTP giữ nguyên v1. Khác biệt có chủ đích: `GET roles/:roleId/users` chỉ trả `{id, email}`; id/roleId sai UUID trả 400 (trước đây 500). Xóa role vẫn là xóa cứng (bảng `rbac_roles` không có `isDeleted`). Nơi khác inject `RbacAccessService`, không còn `RbacCoreService`/`RbacCoreModule`. |
| `users-admin` + `users` (v1, `core_users`) | Lõi `src/v2/core/platform/users/` (base only, manifest `v2-core`) & module `src/v2/modules/users-management/` (route `/api/v2/users-management`, bảng mới `users_management`, backfill từ `core_users`). | Đang chạy song song, V1 giữ nguyên tới khi có lệnh xóa. `users_management` là nguồn chính; mọi ghi user mirror một chiều sang `core_users` cùng transaction (`legacy-core-user.sync.ts`); V1 admin ủy quyền ghi sang V2. Cutover FK là đợt riêng. Xem module skill `erp-users` mục 0. |
| `auth` (v1, `src/auth`, `/api/v1/auth`, `core_refresh_tokens`) | Lõi `src/v2/core/platform/auth/` (base only, manifest `v2-core`) & module `src/v2/modules/auth-sessions/` (route `/api/v2/auth-sessions`, bảng `auth_sessions`, người dùng từ `users_management`, job `auth-sessions-cleanup`). | Chạy song song, V1 giữ nguyên hợp đồng nhưng dùng `UsersAuthService`. JWT dùng chung. Adapter tạm `LegacyRefreshTokenExchange` đổi refresh token v1 sang v2 một lần. Web đăng nhập, refresh, logout, hồ sơ, đổi mật khẩu qua v2. Xem module skill `auth-sessions` và `auth-core`. |
| `audit-core` (v1, `erp_audit_logs`, `/api/v1/audit-logs-core`) | Lõi `src/v2/core/platform/audit/` (base only) & module `src/v2/modules/audit-logs/` (route `/api/v2/audit-logs`, bảng `audit_logs`, backfill từ `erp_audit_logs`, interceptor + writer + retention `ScheduledJob`). | Đã chuyển ghi và đọc. V1 ủy quyền sang v2 (giữ route/hình dạng cũ), web gọi v2. `erp_audit_logs` giữ làm bản lưu. JWT-only theo hành vi cũ; retention chỉ chạy khi `ENABLE_CRON=true`. |
| `accounting-core`, phần danh mục tài khoản (2026-12-13) | Lõi `src/v2/core/data/chart-of-accounts/` (base only) & module `src/v2/modules/chart-of-accounts-management/` (route `/api/v2/chart-of-accounts-management`, bảng `chart_of_accounts_management`, `account_classification_rules`). | V2 là nơi ghi, soi một chiều sang `erp_chart_of_accounts`; V1 ủy quyền ghi. Chưa cutover 7 FK. Bút toán vẫn ở V1. Xem module skill `settings-accounts` mục 0. |
| `erp-attachments-core` + file hóa đơn (v1, `erp_attachments`, `erp_invoice_attachments`, `pdf_file_key`/`xml_file_key`) | Lõi `src/v2/core/platform/file-attachments/` (base only: policy, owner registry, key/sanitize helper) & module `src/v2/modules/file-attachments-management/` (route `/api/v2/file-attachments-management`, bảng `file_attachments`, `file_attachment_settings`, backfill từ dữ liệu hóa đơn cũ, purge job) + owner hóa đơn trong `invoices-finance` (`/api/v2/invoices/:id/attachments`). | Đang chạy song song: API và web V2 xong, backfill staging 5982 dòng. Chưa cutover V1 (Phase 5): route V1 vẫn ghi file. Xem module skill `file-attachments`. |

Họ còn đánh dấu `[LEGACY-CORE]` (đang trong `LEGACY_CORE_ALLOWLIST`): `business-partners-core`. `rbac-core` đã base-only từ 2026-11-23 (entity `Rbac*`, `TypeOrmRbacAccessService` và module `@Global` ở module `rbac-roles`; core chỉ còn enums, helper, hợp đồng và `RbacAccessService` abstract). `table-preferences-core` (base-only: `BaseTablePreferenceEntity`, types, helper; entity/service ở module `table-preferences`), `admin-dashboard-core` (lõi đã xóa; controller/service ở module `admin-dashboard`) và `approval-core` đã base-only từ 2026-11-22 (entity, service, controller factory ở module `approval-management`; core chỉ còn engine, gate helper, `BaseApprovalFields`, `BaseApprovalEventEntity`, cổng `ApprovalEventRecorder`). Chuyển từng họ khi có lệnh; mỗi lần chuyển xong thì gỡ khỏi `LEGACY_CORE_ALLOWLIST` và cập nhật bảng này.

Khi làm module v2 mới không có lõi dùng chung và có bảng mới, dùng `api-module-v2`. Ví dụ PO v2 từng dựng tay theo cấu trúc này đã được gỡ; khôi phục từ commit `5b1ec29` nếu cần tham khảo.

Route v2: `GLOBAL_PREFIX_EXCLUDE` cho phép controller `api/v2/...` không mang prefix `api/v1`. Plop sinh `@Controller('<routePath>')` có prefix `api/v1`, nên module v2 mới truyền `routePath` dạng `api/v2/<tên-module>` (chuỗi đơn, không alias) và cập nhật `global-prefix.config.ts` nếu cần.

Knowledge-Sync: mỗi lần migrate xong, thêm/đổi dòng ở bảng này và cập nhật `.agents/skills/modules/<module>/SKILL.md` của module đó.

## 5c. Cron và job định kỳ (v2)

- Job là class trong module, kế thừa `ScheduledJob` (`@/v2/core/platform/scheduler`). Khai báo `jobName`, `cron`, `timeZone` và `run()`. Không tiêm scheduler vào job.
- `SchedulerJobsModule` (`src/v2/modules/scheduler-jobs/`) import một lần trong `AppModule`. Module này tự tìm mọi provider kế thừa `ScheduledJob` qua `DiscoveryService` và đăng ký.
- Cổng bật/tắt là `ENABLE_CRON` (qua `isCronEnabled()`). Không thêm `@Cron(...)` hay `setInterval` mới để chạy nền trong `src/v2/**`.
- Job phải an toàn khi lặp (chưa có khóa phân tán). Lỗi được cô lập trong `runSafeCronJob`.
- Mẫu tham chiếu: `src/v2/modules/notifications-inbox/jobs/notification-purge.job.ts`. Chi tiết: `.agents/skills/modules/scheduler-jobs/SKILL.md`.

## 5d. Link FK + sửa cục bộ không đè nguồn (`engines/link-override`, 2026-11-23)

Dùng khi phiếu giữ FK tới bản ghi khác nhưng cần sửa giá trị hiển thị trên phiếu mà KHÔNG ghi ngược bản ghi gốc (cùng ý tưởng sync V1→V2 của `cases-garage`).

- **Lõi** `src/v2/core/engines/link-override/` (base-only, manifest `orchestrator`): `helpers/link-override.helper.ts` (hàm thuần `markOverrides`, `applyProjection`, `sourceValues` (giá trị snapshot của field đang override, dùng khi response không trả nguyên `sourceSnapshot`), ...), `entities/base-link-override.columns.ts` (hằng/kiểu cột `source_snapshot`, `overrides`, không `@Entity`), `dto/link-override-meta.dto.ts` (`overriddenFields`, `sourceSnapshot`), `contracts/link-source.port.ts` (interface `LinkSourcePort.findValues(fkId)`), `services/base-link-override.engine.ts` (`BaseLinkOverrideEngine`: `capture`, `applyEdit`, `revert`, `refresh`).
- **Module** tự có: 2 cột jsonb default `'{}'` (`source_snapshot` khóa camelCase, `overrides` `{field:true}`) + migration; class `*LinkSource implements LinkSourcePort` (chỉ ĐỌC bảng nguồn, không ghi); engine con `extends BaseLinkOverrideEngine`; command service ghi qua engine; 2 endpoint `POST :id/links/:field/revert` và `POST :id/links/:field/refresh`; response có `overriddenFields`, `sourceSnapshot`.
- **Quy tắc**: server là nơi lập snapshot (client gửi FK id + giá trị đã sửa); cột hiện có là giá trị hiệu lực; sửa về đúng snapshot tự bỏ cờ; `revert` dùng snapshot đã lưu, không gọi nguồn; `refresh` đọc lại nguồn và ép field. FK id không tồn tại: 404. Giá trị điền vào field song song phải là giá trị NGUỒN (tên thuần), không phải nhãn hiển thị "mã — tên", nếu không sẽ bị đánh dấu đã chỉnh nhầm (lỗi đã gặp ở E2E pilot).
- **Backfill migration**: không ghi `null` vào snapshot cho dòng cũ (sẽ bị coi là đã chỉnh); chỉ backfill dòng có giá trị, còn lại lập snapshot lười ở lần sửa đầu.
- **Pilot**: `procurement-requests-garage` (`branch_id` + `branchName`, FK logic không ràng buộc DB). Mẫu mã: `link-sources/branch.link-source.ts`, `services/procurement-request-link.engine.ts`. `cases-garage` dùng chung helper của lõi; nhánh sync hệ ngoài vẫn có projector riêng.
- **Phạm vi áp dụng**: chỉ field liên kết FK nghiệp vụ (Nhóm A: procurement, goods-receipts, inventory-movements, invoices, debts, cashflow, loans, cases, employees). KHÔNG áp dụng cho khóa cha-con (`*_line.*_id`, `loan_payments.loan_id`...) và FK hệ thống (user/actor/role/audit). Rollout từng module theo plan riêng.
- **Web**: molecule `V2LinkedField` + hook `useLinkedField` (`erp-web/src/v2/shared/components/molecules/v2-linked-field/`), i18n `v2.linkedField.*`.

## 6. Giới hạn

- Không sinh nghiệp vụ, không sinh phân quyền theo dữ liệu, không sinh audit log.
- Không sinh job định kỳ. Thêm job bằng tay theo mục 5c (job kế thừa `ScheduledJob` trong module).
- Không kiểm tra trùng route hay trùng `ErpResource` lúc sinh. Lỗi trùng sẽ lộ khi `tsc` (enum) hoặc lúc chạy (route).
- Scope theo loại (ví dụ `partnerType` của BP) không có trong template: thêm tay vào query service và controller (xem `business-partners-core`).
- Trùng `code` với bản ghi đã xóa mềm: index unique DB không lọc `is_deleted`, nên mã cũ không dùng lại được (lỗi 500). Đây là hành vi V1, cần migration (partial unique index) để sửa.

## 4. Họ workflow (`abstract-services`) và module chứng từ

Dùng cho chứng từ có vòng đời trạng thái (ví dụ đơn mua, phiếu nhập). Họ CRUD dùng `api-core` kiểu `engine` và `api-thin-module`.

1. **`api-core`** với kiểu `abstract-services` sinh khung lõi trong `src/v2/core/<tầng>/<họ>/`:
   - `contracts/<họ>.contract.ts`: kiểu `<Entity>Action` và bảng `<ENTITY>_TRANSITIONS` (mặc định rỗng).
   - `entities/base-*.entity.ts`: cột `id`, `isDeleted`, `status` (mặc định `DRAFT`), `createdBy`, timestamp.
   - `services/abstract-*-command.service.ts`: `transition()` và `createDraft()` chạy trong transaction, khóa `pessimistic_write`, ghi nhật ký `ApprovalEvent`. Hook rỗng đánh dấu `// CUSTOM`: `initialStatus`, `beforeTransition`, `applyFields`.
2. **`api-workflow-module`** (chỉ nhận họ `abstract-services`) sinh module trong `src/v2/modules/<module>/`: entity con, DTO tạo, command con (điền `headerEntity`, `docType`), controller `POST /` và `POST /:id/transition/:action`, module, spec tối thiểu, và RBAC (`ErpResource`). Wiring `app.module.ts` và `data-source.ts` chỉ khi bật `wireInput`.

Quy ước "điền chỗ trống":
- Nghiệp vụ riêng viết ở các hook `// CUSTOM` của command con hoặc lõi, không sửa template.
- Bảng chuyển trạng thái điền trong `contracts/<họ>.contract.ts`, kèm khai báo kiểu `<Entity>Action`.
- Trường trùng với lõi (`status`, `createdBy`, `isDeleted`, `id`) bị từ chối khi sinh.
- Module workflow không có đọc danh sách/chi tiết: dev thêm query service và endpoint `GET` theo nhu cầu.
- Generator không ghi đè file đã có. Đổi mẫu về sau không tự cập nhật các họ/module đã sinh.
