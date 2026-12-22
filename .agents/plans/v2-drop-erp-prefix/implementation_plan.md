# Dọn story cũ trên Plane + KINDU-5269 bỏ tiền tố `erp_` trong V2 (erp-api)

Track: N/A (đổi tên trong V2, contract HTTP giữ nguyên)
Structure: /erp-api-structure (mục 0b đặt tên bảng, boundary spec)
Consistency Check: đạt (xem cuối plan)
Hướng dẫn: N/A (không đổi thao tác người dùng)
Plane: Story KINDU-5269 (In Progress, cycle `1822c82c` 20–25/12, module `v2-layers`); task 1.1.1=5823, 1.1.2=5824, 1.1.3=5825, 2.1.1=5826, 2.1.2=5827, 2.2.1=5828, 2.2.2=5829, 2.2.3=5830, 2.2.4=5831, 2.3.1=5832, 3.1.1=5833, 3.1.2=5834, 3.2.1=5835, 3.2.2=5836. Phase 0 là việc trên Plane, không tạo task.
Bản chốt lưu sau OK: `erp/erp-api/.agents/plans/v2-drop-erp-prefix/implementation_plan.md`

## Context
Story A và B của `v2-layers` đã xong. KINDU-5269 là việc cấu trúc lớn cuối cùng: V2 vẫn còn 8 bảng `erp_*` và các tên class/file `Erp*`, trái mục 0b của `erp-api-structure`. Plane cũng còn nhiều story cũ ở Todo/In Progress mà code đã lên `erp-master`, nên bảng theo dõi đang sai. Mục tiêu: (1) đóng đúng các story đã xong, có bằng chứng; (2) V2 không còn `erp_` trong tên bảng, file, class, trừ các ngoại lệ đã chốt, và có test chặn tái phạm.

Anh đã chốt: chỉ erp-api; tên bảng theo module; bảng đối tác đổi tên kèm view `erp_business_partners` cho V1; sửa import V1 (chỉ đổi tên, không đổi logic); rà story Todo + In Progress.

## 🔎 Tiền lệ trên Plane
- KINDU-5269 · Backlog · chưa có cycle (dự kiến 19–23/01/2027) · Quyết định: **dùng lại**, kéo vào cycle hiện tại `1822c82c` (20–26/12) và cycle kế tiếp.
- KINDU-5229 (Story A, Done): manifest tầng, boundary spec → dùng lại `src/v2/v2-layer-boundary.spec.ts`.
- Migration tiền lệ: `src/migrations/20261118100000-rename-erp-branches-to-branches-management.ts` (đổi tên + view tương thích đọc/ghi), `20261123110000-rename-core-rbac-tables.ts` (+ spec mẫu: up/down cùng số lệnh, không DROP/UPDATE).

## 📝 Spec
- **AC-1**: Mọi story Todo/In Progress có bằng chứng xong (commit trên `erp-master` + checkpoint plan) được chuyển Done kèm task con, có comment ghi commit. Story không rõ thì không đóng, liệt kê cho anh.
- **AC-2**: 8 bảng đổi tên trên `erp_demo`, số dòng không đổi, `down()` trả về đúng tên cũ.
- **AC-3**: V1 vẫn đọc/ghi đối tác qua view `erp_business_partners`; 11 file SQL V1 không sửa.
- **AC-4**: `src/v2` không còn `@Entity('erp_…')`, file `erp-*`/`erp_*`, class `Erp*` ngoài whitelist; route, response, header `x-erp-branch-id`, permission không đổi.
- **AC-5**: spec chặn tái phạm chạy trong jest.
- **AC-6**: tri thức (skill, AFFiNE) khớp code; CI xanh, demo chạy bản mới.

| AC | Task | Verification |
| :--- | :--- | :--- |
| AC-1 | 0.1.1, 0.1.2 | Plane: đếm lại item mở |
| AC-2 | 1.1.1–1.1.3 | spec migration; `migration:run` + đếm dòng |
| AC-3 | 1.1.2, 1.1.3, 3.1.2 | SELECT/INSERT qua view (rollback); smoke V1 công nợ hóa đơn |
| AC-4 | 2.1.x, 2.2.x | `bunx tsc --noEmit`; spec 2.3.1 |
| AC-5 | 2.3.1 | `bunx jest src/v2/v2-layer-boundary.spec.ts` |
| AC-6 | 3.2.1, 3.2.2 | `validate-agent-system.sh`, CI |

## 💡 Giải thích dễ hiểu
- **Hiện tại**: phiếu mua hàng ERP lưu ở bảng `erp_proc_orders`, đối tác ở `erp_business_partners`, code gọi `ErpBusinessPartner`, `@ErpBranchId`. Garage thì đã chuẩn (`proc_orders_garage`).
- **Sau khi làm**: `erp_proc_orders` → `proc_orders_erp`; `erp_business_partners` → `business_partners_management`; class `BusinessPartner`, `@BranchId`. Người dùng không thấy khác: URL, dữ liệu, quyền giữ nguyên.
- **Ví dụ**: báo cáo công nợ hóa đơn V1 chạy `SELECT … FROM erp_business_partners`. Sau migration tên này là một *view* (bảng ảo trỏ vào `business_partners_management`), nên câu SQL cũ vẫn trả đúng 1 dòng đối tác MST `0304909397` như trước. Màn hình đối tác V2 đọc thẳng bảng mới.

## ⚠️ User Review Required
- Story cũ có dấu hiệu "làm xong một phần" hoặc "bị thay thế" (ví dụ việc V1 sau khi KGara tắt) em chỉ **đề xuất Cancel**, anh duyệt danh sách rồi em mới đổi.
- View `erp_business_partners` chặn `ALTER COLUMN TYPE` trên bảng mới. Migration sau này muốn đổi kiểu cột thì phải bỏ view trước. View bỏ hẳn khi tắt V1.
- Tên class mua hàng ERP: `ErpProcurementOrdersModule` → `ProcurementOrdersModule` (theo story). Em sẽ grep trùng tên trước; trùng thì dùng `ProcurementOrdersErpModule`.

## ❓ Open Questions
- Không còn. Giả định: migration chỉ chạy `erp_demo`; staging/production làm khi anh yêu cầu sync downstream.

---

## Phase 0: Dọn story cũ (Plane, không sửa code)

Phạm vi: 93 item Todo/In Progress của KINDU, bỏ qua story đang làm từ 20/12 trở đi (5786 `cases-garage-detail-layout`, 5811 `garage-kgara-sync`).

Phân loại sơ bộ (đã đối chiếu git log, sẽ kiểm lại ở 0.1.1):

| Nhóm | Story (task con đi kèm) | Bằng chứng sơ bộ | Đề xuất |
| :--- | :--- | :--- | :--- |
| Có commit khớp | 3105, 3597 (3108, 3601, 3629) `garage-cashflow-v2` | web `0fd2b456`, `c3ade61d` | Done |
| | 3328 `v2-layout` (3338, 3356, 3365) | web `2e936335`, `dcd4d76a` | Done (3338 E2E: kiểm) |
| | 3266, 3307 `customer-care-garage` (3292) | api `a15c0e8d`, web `15b1e3d1` | Done |
| | 3357 `garage-debts-voucher-drawer` (3362, 3363) | web `ac2bbd52` | Done nếu skill đã cập nhật |
| | 3486, 3495 `garage-tabs-regroup` (3494) | web `15c9fef1` | kiểm |
| | 4625 `garage-customers` (4630) | web `ea2ef1e3` | Done |
| | 4719 nhân bản phiếu DV | web `e3d944b7`, `dd6ca63e` | Done |
| | 4947 `v2-standalone-garage` smoke | api `b0545feb` | Done; 4960 giữ Todo |
| | 2262 `garage-oj-invoice-debt` (2270, 2272) | api `65feffb0`, web `c9d497af` | kiểm (2270, 2272 là việc dữ liệu production) |
| | 4773 `garage-native-case-debts` (4782, 4783) | api `e0148d04` (theo memory) | kiểm |
| Chưa thấy commit | 1650, 2208/2218, 2437, 2469/2606, 2892, 3340/3345, 3349/3354, 3419, 3750/3762, 3857, 4282, 4942 (4944–4946) | — | đọc plan + Plane comment |
| Có thể bị thay thế | 3511, 4017 `garage-debts-cleanup` (3516–3521) | script V1, nhóm hoa hồng/đối soát đã xóa ở KINDU-4905 | đề xuất Cancel |
| Chưa làm, còn giá trị | 4173 `cashflow-management-ui`, 4252 `cashflow-accounts` (task 7.x) | không có commit | giữ, sửa ngày ảo 2028 nếu anh muốn |

- [x] **0.1.1 Đối chiếu bằng chứng từng story**
  - Nguồn: `.agents/plans/<slug>` ở workspace và hai repo (checkpoint), `git log erp-master` hai repo, comment Plane. Cả task con.
  - DoD: bảng cuối cùng gồm Done / Đề xuất Cancel / Giữ, mỗi dòng Done có commit hoặc checkpoint.
  - Verification: mọi story Done trong bảng có ít nhất một hash commit đã lên `github-industries/erp-master`.

### Kết quả 0.1.1 (22/12/2026)
Mọi commit dẫn chứng đã kiểm `merge-base --is-ancestor` với `github-industries/erp-master`.

**A. Done (đủ bằng chứng)**: 
| Item | Bằng chứng |
| :--- | :--- |
| 2208 (2216, 2217), 2218 | API `garage-cashflow-query.engine` xử lý `__ALL_MATCHING__`; popover hết ring trắng; `GarageCashflowTable.paymentCells.test.tsx`; cột có `showBlankOption` |
| 2437 (cha 2429 Done) | `standardize-table/references/v2-table.md` có preset ngày active |
| 2892 (cha 2882 Done) | plan `erp-web-shell-fixes` mọi task [x] |
| 3105 (3108), 3597 (3601, 3629) | web `c3ade61d`, `0fd2b456` |
| 3266 (3292), 3307 | api `a15c0e8d`, web `15b1e3d1` |
| 3328: 3356, 3365 | web `2e936335` |
| 3340 (3345) | web `821b6519`, `87da34b1` |
| 3349 (3354) | `src/v2/core/debts/.../debtGroupTable.rowActions.tsx` + test |
| 3357 (3362, 3363) | web `ac2bbd52`; skill `debts-garage` có `rowActions` |
| 3419 (cha 3411 Done) | story `WithSelection` trong `V2StandardTable.stories.tsx` |
| 3486 (3494), 3495 | web `15c9fef1`, `94554e86`, `c3ade61d`; E2E `garage-tabs-regroup.e2e.mjs` |
| 3750 (3762) | api `7fe9ff63` (KINDU-3750) |
| 3857 (cha 3848 Done) | skill `modules/spreadsheet-personal/SKILL.md`, web `ee1db86d` |
| 4282 | `CasesGarageDrawer.edit.ts` có mục in Lợi nhuận dự kiến |
| 4625 (4630) | web `ea2ef1e3` |
| 4719 | web `e3d944b7`, `dd6ca63e` |
| 4773: 4783 | api `e0148d04` |
| 4942 (4944, 4945, 4946) | web `dbf1b3ea`; `GarageCaseEntrySummaryTable` + test + skill |
| 4947 | api `b0545feb` |

**B. Anh quyết (đề xuất)**:
| Item | Hiện trạng | Đề xuất |
| :--- | :--- | :--- |
| 2262 + 2270, 2272 | code lên remote (`65feffb0`, `c9d497af`); 2270 plan ghi "không còn áp dụng"; 2272 smoke production chưa chạy | story Done, 2270 Cancel, 2272 Cancel |
| 3328: 3338 E2E Ctrl+K | không có file E2E | Cancel 3338 rồi Done story |
| 4773: 4782 E2E phiếu V2 → công nợ | chưa chạy; nay đã có smoke `garage-v2-standalone` | Cancel 4782 rồi Done story |
| 3511 (3516–3521), 4017 | script dữ liệu production (`162c541b`, `222a0a65`); sao kê V2 production đã rã liên kết 20/12 (KINDU-5369) | Cancel |
| 2469 (2606) | QC staging + tờ hỏi kế toán hoa hồng KGara; KGara đã tắt, chuỗi hoa hồng V1 đã xóa | Cancel |

**C. Giữ**: 1650 (cycle 25/01), 4173 và task 6.x/4190, 4252 và task 7.x, 4960, 5786, 5811.

- [x] **0.1.2 Cập nhật Plane** (22/12/2026, anh OK nhóm A + B)
  - Done: 23 task + 19 story (nhóm A trừ 4947, cộng 2262, 3328, 4773), mỗi story có comment ghi commit.
  - Cancelled: 2270, 2272, 3338, 4782, 3516–3521, 3511, 4017, 2606, 2469; kèm 2604, 2613 (task Backlog con của 2469) để story không còn con mở.
  - 4947 giữ In Progress vì task con 4960 còn Todo.
  - Verification: Todo + In Progress còn 43 = 15 item 5269 + 4 item 5786 + nhóm C (1650/1654/1667, 4173/4190/4255–4257, 4252/4258–4270, 4947/4960). PASS.

## Phase 1: Database

Bảng đổi tên (8):

| Cũ | Mới |
| :--- | :--- |
| `erp_business_partners` | `business_partners_management` (+ view `erp_business_partners`) |
| `erp_approval_events` / `erp_approval_settings` | `approval_events_management` / `approval_settings_management` |
| `erp_proc_orders` / `erp_proc_order_lines` / `erp_proc_order_acceptances` | `proc_orders_erp` / `proc_order_lines_erp` / `proc_order_acceptances_erp` |
| `erp_proc_requests` / `erp_proc_request_lines` | `proc_requests_erp` / `proc_request_lines_erp` |

Giữ nguyên: bảng V1 mà V2 đọc (`erp_invoices`, `erp_invoice_items`, `erp_attachments`, `erp_journal_entries`, `erp_bank_transactions`, `erp_chart_of_accounts`, `erp_module_*`…), enum `ErpAction`/`ErpResource`, hậu tố module `-erp`, header `x-erp-branch-id`.

- [x] **1.1.1 Kiểm schema thật trên `erp_demo` (chỉ đọc)**
  - `SELECT current_database();` rồi lấy từ `pg_constraint`, `pg_indexes`, `pg_depend`: PK/FK/UQ/index, sequence, trigger, view phụ thuộc của 8 bảng. FK từ bảng khác vào `erp_business_partners` (5 FK theo migration cũ) đi theo OID, không cần sửa.
  - DoD: danh sách tên ràng buộc/index chứa `erp_` ghi vào plan.

### Kết quả 1.1.1 (22/12/2026, `erp_demo`, phiên read-only)
- Số dòng: `erp_business_partners` 343, `erp_approval_events` 433, `erp_approval_settings` 2, năm bảng `erp_proc_*` đều 0.
- Tên mới chưa tồn tại (0 dòng). Không có sequence (PK uuid), trigger, view phụ thuộc, hay enum mang tên bảng.
- FK từ bảng khác vào `erp_business_partners` (đi theo OID, giữ tên): `FK_cashflow_vouchers_garage_partner_id`, `FK_erp_bank_txn_partner_id`, `FK_34e197008b6744e01c236d9c230`, `FK_b068e64488f5e3d09d863faac1c`, `FK_cashflow_vouchers_management_partner_id`. Không bảng ngoài nào FK vào 7 bảng còn lại.
- Ràng buộc cần đổi tên (28): `erp_` → tiền tố bảng mới.
  - business_partners: `erp_business_partners_pkey`, `CHK_erp_business_partners_extra_data_object`.
  - approval: `PK_erp_approval_events`, `PK_erp_approval_settings`.
  - proc_orders: `PK_erp_proc_orders`, `UQ_erp_proc_orders_no`, `FK_erp_proc_orders_request`, `CHK_erp_proc_orders_source`, `CHK_erp_proc_orders_extra_data_object`.
  - proc_order_lines: `PK_erp_proc_order_lines`, `FK_erp_proc_order_lines_order`, `FK_erp_proc_order_lines_request_line`, `CHK_erp_proc_order_lines_type`, `CHK_erp_proc_order_lines_fulfilled`, `CHK_erp_proc_order_lines_extra_data_object`.
  - proc_order_acceptances: `PK_erp_proc_order_acceptances`, `FK_erp_proc_acc_line`, `FK_erp_proc_acc_order`, `CHK_erp_proc_acc_qty`, `CHK_erp_proc_order_acceptances_extra_data_object`.
  - proc_requests: `PK_erp_proc_requests`, `UQ_erp_proc_requests_no`, `CHK_erp_proc_requests_extra_data_object`.
  - proc_request_lines: `PK_erp_proc_request_lines`, `FK_erp_proc_request_lines_request`, `CHK_erp_proc_request_lines_type`, `CHK_erp_proc_request_lines_qty`, `CHK_erp_proc_request_lines_extra_data_object`.
- Index không phải ràng buộc (20): `IDX_erp_approval_events_doc`; `IDX_erp_business_partners_tax_code`, `UQ_erp_business_partners_code_active`; `IDX_erp_proc_acc_line`, `IDX_erp_proc_acc_order`; `IDX_erp_proc_order_lines_{item,order,request_line}`; `IDX_erp_proc_orders_{approver_id,deleted,fulfillment,request,status,supplier}`; `IDX_erp_proc_request_lines_{item,request}`; `IDX_erp_proc_requests_{approver_id,deleted,ordering,status}`.
- Quy tắc đổi tên cho 1.1.2: thay tên bảng cũ trong tên bằng tên bảng mới; riêng viết tắt `erp_proc_acc` → `proc_order_acceptances_erp`, `erp_business_partners_pkey` → `PK_business_partners_management`. Khối `DO` kiểm tồn tại vì staging/production có thể lệch tên.
- Code nhắc tên index (sửa ở 2.1.1): `approval-event.entity.ts:9` `IDX_erp_approval_events_doc`; `erp_business_partner.entity.ts:13` `UQ_erp_business_partners_code_active`, `:35` `IDX_erp_business_partners_tax_code`. Không có code bắt lỗi theo tên ràng buộc.
- [x] **1.1.2 Migration `20261222100000-drop-erp-prefix-v2-tables.ts` + spec** (22/12: spec 6/6 PASS, eslint, prettier, tsc sạch; up/down mỗi bên 58 lệnh)
  - `up()`: đổi tên 8 bảng; đổi tên ràng buộc/index có chữ `erp_` trong khối `DO` kiểm tồn tại (tránh lỗi `RENAME CONSTRAINT` không `IF EXISTS` mà đợt đối chiếu đã ghi); tạo view `erp_business_partners AS SELECT * FROM business_partners_management` (view đơn giản nên ghi được, như `erp_branches`). Không DROP, UPDATE, ALTER COLUMN.
  - `down()`: bỏ view, đổi tên ngược, bảng đổi cuối.
  - Spec theo mẫu `20261123110000-rename-core-rbac-tables.spec.ts`.
  - Verification: `bunx jest src/migrations/2026122x…-drop-erp-prefix-v2-tables.spec.ts`
- [x] **1.1.3 Chạy trên `erp_demo`** (báo tên DB trước khi ghi)
  - Kết quả (22/12, DB `erp_demo`): anh chốt chạy → kiểm → revert, để CI chạy migration thật lúc push (pipeline có "DB migration gate" trước deploy API; `DATABASE_URL_TEST` cũng là `erp_demo`). `migration:run` Applied 1; số dòng 8 bảng trước/sau giống nhau (343, 433, 2, còn lại 0); view `erp_business_partners` relkind v, đọc 343 dòng; 5 FK trỏ bảng mới; 0 constraint/index còn tên cũ; INSERT qua view thấy trong bảng mới, ROLLBACK về 0. `typeorm migration:revert` (CLI, `data-source.cli.ts`) thành công: tên cũ đủ 8 bảng, 28 constraint, 20 index, PK `erp_business_partners_pkey`, 5 FK, `migration:show` Pending 1. Smoke 3.1.2 chuyển sau push (anh chốt).
  - Đếm dòng 8 bảng trước/sau; `SELECT` qua view; `INSERT` qua view trong `BEGIN … ROLLBACK`; thử `migration:revert` rồi chạy lại.
  - Chú ý: demo đang chạy code cũ nên sẽ lỗi phần mua hàng ERP/duyệt cho tới khi deploy 3.2.2. Chạy sát lúc push.

## Phase 2: API

Đổi tên bằng script codemod dry-run trước (theo tiền lệ `move-v2-cores`), mỗi nhóm một commit. Mỗi nhóm vượt giới hạn 1–2 file nhưng là đổi tên cơ học nên gom theo nhóm ký hiệu.

- [x] **2.1.1 Entity** (22/12: 8 `@Entity` + 3 `@Index` đổi tên; `git mv` entity sang `business-partner.entity.ts`, class `ErpBusinessPartner` → `BusinessPartner` ở 25 file gồm 11 file V1 và `core.manifest.json`; tsc, eslint sạch; jest 189 suite/1281 test PASS): `@Entity` và `@Index` của 8 bảng (`procurement-*-erp/entities/*`, `approval-management/entities/*`, `core/data/business-partners/entities/erp_business_partner.entity.ts` → `business-partner.entity.ts`, class `BusinessPartner`, index `UQ_business_partners_management_code_active`…). Verification: `bunx tsc --noEmit`
- [x] **2.1.2 SQL thô trong `src/v2`** (khoảng 19 file đối tác, 5 file duyệt, vài file mua hàng): đổi sang tên bảng mới. Verification: `bunx jest --findRelatedTests <các file đổi>`
  - Kết quả (22/12): 24 file `src/v2` (SQL, chuỗi test, comment) đổi sang tên mới; grep tên cũ trong `src/v2` = 0. tsc=0, eslint=0, prettier sạch; jest 113 suite / 654 test PASS (business-partners, approval, netoff, cashflow, procurement, customers-garage). V1 giữ nguyên, đọc qua view.
- [x] **2.2.1 `ErpBusinessPartner*` → `BusinessPartner*`** (Query/Command/Options/InvoiceSync service, DTO, mapper, code helper, controller `business-partners-management`, tên file) + sửa import ở 14 file V1 (`basic-masters-core`, `public-warranty`, `goods-*-core`, entity `erp_bank_transaction`, `erp_operating_expense`, `erp_purchase_order`, `db/data-source.ts`…), chỉ đổi tên. Verification: `bunx tsc --noEmit` + `bunx jest src/v2/core/data/business-partners src/v2/modules/business-partners-management`
  - Kết quả (22/12): `git mv` 22 file `erp-business-partner*` → `business-partner*`; 15 ký hiệu `*ErpBusinessPartner*` → `*BusinessPartner*` (kể cả `core.manifest.json`). Không trùng tên có sẵn; không file V1 nào dùng các ký hiệu này. tsc=0, eslint=0, prettier sạch; jest toàn bộ 1271 suite / 8392 test PASS (2 suite skip sẵn). Skill module cập nhật ở 3.2.1.
- [x] **2.2.2 `ErpBranch*` → `Branch*`** (controller, DTO, mapper ở `branches-management`, tên file). Verification: `bunx jest src/v2/modules/branches-management`
  - Kết quả (22/12): `git mv` 9 file `erp-branch*` → `branch*` trong `branches-management`; đổi `CreateErpBranchDto`, `UpdateErpBranchDto`, `ErpBranchController`, `ErpBranch(List)ResponseDto`, `toErpBranchResponse`, `assertErpBranchExists`, `Create/UpdateErpBranchInput`. Không trùng tên. tsc=0, eslint=0, prettier sạch; jest 117 suite / 771 test PASS (branches-management, core/platform/branches, cashflow-garage, boundary). Còn `ErpBranchId`, `parseErpBranchHeader`, `erp-branch-id.decorator` cho 2.2.3.
- [x] **2.2.3 `@ErpBranchId` → `@BranchId`** (158 chỗ), `parseErpBranchHeader` → `parseBranchHeader`, `ERP_BRANCH_HEADER` → `BRANCH_HEADER`, file `branch-id.decorator.ts`. **Giá trị header `x-erp-branch-id` giữ nguyên.** Verification: `bunx jest src/v2/core/platform/branches` + tsc
  - Kết quả (22/12): anh chốt tên `@CurrentBranchId` (thay `@BranchId`) vì V1 `kgara-api-core` đã có decorator `BranchId` đọc `x-kgara-branch-id`, tránh import nhầm. Đổi `ErpBranchId` → `CurrentBranchId`, `parseErpBranchHeader` → `parseBranchHeader`, `ERP_BRANCH_HEADER` → `BRANCH_HEADER`, file `erp-branch-id.decorator(.spec).ts` → `current-branch-id.decorator(.spec).ts`; 33 file. Giá trị header `x-erp-branch-id` giữ nguyên. tsc=0, eslint=0, prettier sạch; jest `src/v2` 882 suite / 5712 test PASS (1 suite skip sẵn).
- [x] **2.2.4 `ErpProcurement*` → `Procurement*`** (module, service, controller của `procurement-orders-erp`, `procurement-requests-erp`; `app.module.ts`). Grep trùng tên trước. Verification: `bunx jest src/v2/modules/procurement-orders-erp src/v2/modules/procurement-requests-erp`
  - Kết quả (22/12): 6 ký hiệu `ErpProcurement(Orders|Requests)(Module|Service)`, `ErpProcurement(Order|Request)Controller` → `Procurement*`, 11 file gồm `app.module.ts`. Không trùng tên. tsc=0, eslint=0, prettier sạch; jest 17 suite / 100 test PASS (procurement-*-erp, core procurement, approval-actor-wiring).
- [x] **2.3.1 Spec chặn tái phạm** trong `src/v2/v2-layer-boundary.spec.ts` (hoặc `v2-naming.spec.ts` cạnh đó): trong `src/v2` cấm `@Entity('erp_…')`, file bắt đầu `erp-`/`erp_`, class/hằng bắt đầu `Erp`/`ERP_`, và SQL nhắc bảng `erp_*` ngoài danh sách bảng V1 được đọc. Whitelist: `ErpAction`, `ErpResource`, `erp-action.enum.ts`, `erp-resource.enum.ts`, hậu tố `-erp`/`_erp`, tên DB `erp_demo`/`erp_greenway_*` trong script. Verification: `bunx jest src/v2/v2-layer-boundary.spec.ts`
  - Kết quả (22/12): file mới `src/v2/v2-naming.spec.ts` (anh chốt). 4 quy tắc: file `erp-*`/`erp_*` (miễn 2 enum), ký hiệu export `Erp*`/`ERP_*` (miễn `ErpAction`, `ErpResource`; hằng nội bộ như `ERP_FIELDS` không chặn), `@Entity('erp_*')`, 8 tên bảng cũ. Đổi so với plan: chặn đúng 8 bảng cũ thay vì whitelist ~35 bảng V1. jest 2 suite / 13 test PASS (naming + boundary); thử file vi phạm tạm: 4 test đỏ đúng chỗ, đã xóa file thử. tsc=0, eslint=0.

## Phase 3: QC và tri thức

- [x] **3.1.1 Kiểm tĩnh**: `bunx tsc --noEmit`, eslint các file đổi, `bunx jest src/v2 src/migrations` (một lần ở QC).
  - Kết quả (22/12): `bun run check:ci` PASS (tsc, eslint, prettier toàn repo); `bunx jest --forceExit` 1272 suite / 8399 test PASS (2 suite, 59 test skip sẵn); `bun run build` PASS, có `dist/main.js`, không có `dist/src/main.js`; migration có trong `dist/migrations`. Code V1 build ra chỉ còn `erp_business_partners` (21 chỗ, chạy qua view), không còn tên bảng mua hàng/duyệt cũ.
- [x] **3.1.2 Smoke trên `erp_demo`** (API local, tài khoản `ai-test-*`): `test:smoke:procurement`, `clone-procurement`, `link-override-procurement-requests`, `test:smoke:branches`, `garage-v2-branch-scope`; gọi API V1 công nợ hóa đơn và danh mục đối tác (đọc qua view); E2E web `invoice-partner-insights-v2`, `invoice-partner-lines-v2`.
  - Kết quả (22/12, `erp_demo`, API local restart từ code `ce1bf0d4`): procurement 73/73, link-override 24/24, probe API V1/V2 đọc đối tác (debts V1 qua view, purchase/sales-orders, business-partners, procurement-*-erp, cashflow-vouchers-management) 10/10, E2E web invoice-partner-insights-v2 và invoice-partner-lines-v2 PASS. Smoke cũ chưa cập nhật, không phải lỗi đổi tên: clone 50/55 (luật người duyệt 445dabed), branches 18/24 (`employeeCode` tự cấp 80d44037), garage-v2-branch-scope 23/25 (chi nhánh garage mặc định PQ). Dữ liệu smoke đã tự xóa mềm.
- [x] **3.2.1 Tri thức**: `erp-api-structure/references/v2-module.md` mục 0b (đã đổi 8 bảng, danh sách ngoại lệ, view `erp_business_partners` chờ bỏ khi tắt V1); module skill đối tác, chi nhánh, mua hàng ERP, duyệt; AFFiNE `pNIpahgZS4`, `f9Lz1ALMQm`; `/sync-agents`; `validate-agent-system.sh`.
  - Kết quả (22/12): `v2-module.md` mục 0b thêm bảng 8 tên đổi, view, ngoại lệ, `@CurrentBranchId`, `v2-naming.spec.ts`; 26 file `.agents` (module skill, `erp-e2e-api-smoke`, workflow `erp-api-structure`) đổi tên bảng/class/file; giữ cố ý `ErpBranch` (sơ đồ entity V1 journal-entry) và `ErpBusinessPartnersPage` (web); skill `business-partners-core` thêm ghi chú view. `sync-agents` OK, `validate-agent-system.sh` PASS. AFFiNE `pNIpahgZS4` thêm mục KINDU-5269, trỏ mục 0b; `f9Lz1ALMQm` không có tên cũ, không sửa.
- [x] **3.2.2 Final Gate**: commit → `git pull --rebase github-industries erp-master` → push → CI xanh → demo chạy bản mới (đi kèm 1.1.3). Story 5269 Done.
  - Kết quả (22/12): `/erp-local-changes-audit` PASS (2 file V1 CRIT tồn đọng chỉ đổi import; route, quyền, header, constructor không đổi). Commit `ce1bf0d4`, rebase trên 4 commit mới (tsc, naming, boundary, migration spec PASS lại), push `erp-master`. CI run 50936323166 xanh cả 5 job. `erp_demo` sau deploy: 8 bảng tên mới, số dòng giữ nguyên, view `erp_business_partners` có, migration đã ghi.

## Rollback
- DB: `migration:revert` (bỏ view, đổi tên ngược). Code: revert các commit Phase 2. Không mất dữ liệu vì chỉ đổi tên.

## Ngoài phạm vi
- erp-web (tên `Erp*` ở web), staging/production và sync `erp-greenway-*`/`erp-klotus-*`, sửa 11 file SQL V1, Backlog Plane.

## ⏸️ Session Checkpoint
- **Active Task**: None (xong)
- **Tiến độ**: 21/12 đã OK plan, tạo xong Plane (15 item Todo).
- **Hành động tiếp theo khi Resume**: Story KINDU-5269 Done (22/12). Việc mở ngoài phạm vi: cập nhật 3 smoke cũ (clone, branches, garage-v2-branch-scope); staging/production chạy migration khi sync downstream.
