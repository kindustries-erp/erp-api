# Spreadsheet: tách `spreadsheet-core` / `spreadsheet-personal` (DB, API, Web), menu chuột phải, trỏ ô bằng phím, thao tác Excel, đồng nhất V2

Track: Full-stack (DB → API → UI → QC)
Structure: /erp-api-structure (core `<họ>-core` base-only, module `<gốc>-<biến thể>`, bảng `<gốc>_<hậu tố>`, Facade, enum) + /erp-ui-structure (core theo họ, Atomic, 180/250 dòng, i18n VI/EN, No Blue, stories)
Consistency Check: đạt.
- Đổi tên bảng, route và PageKey là thay đổi hợp đồng, có lệnh của anh.
- Dữ liệu JSON giữ nguyên giá trị chuỗi, vì enum dùng string value trùng giá trị cũ.
- Slug cũ được giữ làm `LEGACY_SLUGS`.
Plane: chờ `OK`. Story `[spreadsheet-personal] 5. Tách spreadsheet-core/personal, menu chuột phải, trỏ ô, thao tác Excel, đồng nhất V2`, liên kết `KINDU-3877`.
RequestFeedback: true

## Context

Anh yêu cầu 8 việc:

1. Menu chuột phải cho từng ô.
2. Gõ `=` rồi gõ chữ phải hiện gợi ý hàm. Sau khi Tab chọn hàm, mũi tên phải chọn ô, không di chuyển con trỏ chữ.
3. Thêm thao tác Excel thông dụng. Anh đã chọn đủ 4 nhóm:
   - chèn/xóa dòng, cột
   - fill handle
   - tìm/thay thế + phím tắt
   - hàm thông dụng
4. Dùng V2 component (button, tooltip, combobox…), radius đồng nhất.
5. Nút toolbar không thấy trạng thái active.
6. **Mới:** tách `erp-web` và `erp-api` thành `v2/core/spreadsheet-core` và `v2/modules/spreadsheet-personal` theo chuẩn, đổi cả tên bảng DB.
7. **Mới:** dùng enum ở mọi chỗ có thể.
8. **Mới:** đạt `/erp-ui-structure` và `/erp-api-structure`.

### Hàm đang có (45 hàm, `formula-functions.ts`)

| Nhóm | Hàm |
|---|---|
| Tổng, đếm | SUM, SUMIF, SUMIFS, AVERAGE, AVERAGEIF, COUNT, COUNTA, COUNTIF, MIN, MAX |
| Toán | ROUND, ROUNDUP, ROUNDDOWN, ABS, INT, MOD, POWER, SQRT |
| Logic | IF, IFS, IFERROR, AND, OR, NOT, ISBLANK, ISNUMBER |
| Văn bản | CONCAT, CONCATENATE, LEN, LEFT, RIGHT, MID, TRIM, UPPER, LOWER |
| Tài chính | PMT, FV, PV |
| Ngày | TODAY, NOW, YEAR, MONTH, DAY (3 hàm cuối chỉ trả theo **hôm nay**, chưa nhận tham số) |

### Hiện trạng và nguyên nhân (đã kiểm chứng)

**Cấu trúc API (lệch chuẩn):**
- Mọi thứ nằm trong `src/v2/modules/personal-spreadsheets/`: entity, types, export service 220 dòng, DTO 231 dòng.
- Chưa có lõi `spreadsheet-core`.
- Route `api/v2/personal-spreadsheets`, bảng `personal_spreadsheets`.
- Literal union lặp ở 3 nơi: `types/spreadsheet-sheet.types.ts`, `@IsIn([...])` trong DTO, và web `CellFormatType`.

**Cấu trúc Web (lệch chuẩn):**
- Lõi `src/v2/core/spreadsheet/` chỉ có engine.
- Lưới, toolbar, formula bar, sheet tabs, command bar và toàn bộ hook nằm ở module `personal-spreadsheets`. Chuẩn yêu cầu UI, rule và hook của họ nằm ở core; module chỉ giữ API, page, cấu hình ghép và locale riêng.

**Ràng buộc chéo:**
- DTO API kiểm từng field style (`IsIn`, whitelist).
- Field mới (`strike`, `freezeCol`) phải thêm vào DTO, nếu không lúc lưu sẽ bị lọc mất hoặc bị từ chối.

**Gợi ý hàm không hiện:**
- Popover nằm trong `<td>`. Ô có `overflow-hidden` (`SpreadsheetGridCell.tsx#L120`) và khung lưới có `overflow-auto`, nên popover bị cắt.
- E2E cũ chỉ kiểm phần tử có trong DOM, không kiểm có hiển thị.

**Mũi tên di chuyển con trỏ chữ:** `useFormulaInputKeys.ts` chưa có Point mode; trỏ ô hiện chỉ làm được bằng chuột.

**Active state không thấy:**
- Nút active dùng `variant="secondary"`, tức `bg-secondary`.
- Theme không khai báo `--secondary`, nên màu rơi về `--muted`. Ở dark theme là `#2a2a2a` hoặc `#16191f`, gần như trùng nền card.

**Radius lệch:** `V2Button xs` bo `rounded` (4px), `sm` bo `rounded-md`. Ngoài ra còn `rounded-lg` và `rounded-xl` lẫn lộn.

## 🔎 Tiền lệ trên Plane

- `KINDU-3826` / `3848` / `3858` / `3877` (Story 1–4 của module): đều Done; Story 3, 4 chưa commit.
- Quyết định: tạo Story 5, liên kết `KINDU-3877`.
- Module Plane `personal-spreadsheets` giữ nguyên id; đổi tên hiển thị sang `spreadsheet-personal` nếu anh đồng ý.

## 📝 Spec

**In-Scope:**
- `erp-api`:
  - `src/v2/core/spreadsheet-core/` (mới)
  - `src/v2/modules/spreadsheet-personal/` (đổi từ `personal-spreadsheets`)
  - migration
  - `app.module.ts`, `db/data-source.ts`
  - skill module
- `erp-web`:
  - `src/v2/core/spreadsheet-core/` (đổi từ `core/spreadsheet`, nhận thêm UI và hook)
  - `src/v2/modules/spreadsheet-personal/`
  - PageKey, route, nav, locale
  - `V2ContextMenu` (thêm `shortcut?`)
  - E2E, skill

**Out-of-Scope:**
- Gộp ô (merge), comment trong ô, xuất style ra `.xlsx`.
- Sửa `--secondary` toàn app.
- Đổi tên các họ khác cho thống nhất hậu tố `-core` (ví dụ web `core/debts`).

| AC | Mô tả | Task |
|---|---|---|
| AC-0 DB | Bảng đổi `personal_spreadsheets` → `spreadsheet_personal` bằng migration có `down`, đổi tên kèm PK, CHECK và index. Dữ liệu `erp_demo` còn đủ (đếm trước và sau khớp). | 1.1.3 |
| AC-0 API | • `spreadsheet-core` chỉ có base (abstract entity, enum, type, DTO con dùng chung, engine xuất xlsx thuần, manifest, SKILL.md có bảng ≥3 use case), không `@Entity`/`@Controller`<br>• `spreadsheet-personal` gồm entity `SpreadsheetPersonalEntity` (bảng `spreadsheet_personal`), route `api/v2/spreadsheet-personal`, Facade + query/command service, mapper, response DTO<br>• Enum thay mọi `IsIn` literal (`@IsEnum`)<br>• Thêm `strike`, `freezeCol`<br>• Scanner `--strict` sạch | 1.1.1, 1.1.2, 1.1.4 |
| AC-0 Web | • `core/spreadsheet-core` chứa engine, domain + enum, UI (lưới, toolbar, fx, command bar, sheet tabs, context menu, find/replace), hook, tone, locale `v2.spreadsheet.*`; không import module, không chứa tên module<br>• `modules/spreadsheet-personal` chỉ có `api/` (route mới), `pages/`, `drawers/` (danh sách đã lưu), cấu hình ghép, locale riêng<br>• PageKey/slug `spreadsheet-personal`, slug cũ vào `LEGACY_SLUGS`<br>• Enum thay literal union | 2.1.1–2.1.3 |
| AC-1 | Chuột phải trên ô, header cột hoặc số dòng mở `V2ContextMenu` (icon + phím tắt). Gồm:<br>• Cắt, Sao chép, Dán, Dán giá trị<br>• Chèn dòng trên/dưới, Chèn cột trái/phải<br>• Xóa dòng, Xóa cột<br>• Xóa nội dung, Xóa định dạng<br>• Sắp xếp A→Z / Z→A<br>• Lọc theo giá trị ô | 5.2.1, 5.2.2 |
| AC-2 | Gợi ý hàm hiện đầy đủ (portal), kể cả ở ô cuối.<br>Sau `(`, `,`, toán tử, hoặc ngay sau tham chiếu vừa trỏ:<br>• Mũi tên chọn ô và chèn hoặc thay tham chiếu<br>• Shift+mũi tên mở rộng thành vùng<br>• Gõ ký tự khác thì kết thúc trỏ<br>• F2 đổi chế độ<br>Ô bắt đầu sửa bằng cách gõ thẳng và không phải công thức: mũi tên commit rồi di chuyển. | 5.1.1, 5.1.2 |
| AC-3 | Chèn/xóa dòng, cột (dời tham chiếu ở mọi sheet, `#REF!`, undo 1 bước).<br>Fill handle.<br>Tìm/thay thế (Ctrl+F/H).<br>Phím tắt: Ctrl+Shift+V, Ctrl+Enter, Ctrl+5, Ctrl+Shift+1/3/4/5.<br>Tự giãn cột; cố định dòng + cột.<br>Hàm mới: VLOOKUP, XLOOKUP, INDEX, MATCH, COUNTIFS, AVERAGEIFS, MAXIFS, MINIFS, SUMPRODUCT, TEXT, SUBSTITUTE, FIND, DATE, EDATE, EOMONTH, WEEKDAY; YEAR/MONTH/DAY nhận tham số ngày, không truyền thì trả theo hôm nay. | 4.1.1–4.2.2 |
| AC-4 | UI chỉ dùng V2 atom, `V2Tooltip`, `V2Combobox` (định dạng số, cỡ chữ), `V2ContextMenu`. Radius 2 mức: khung `rounded-xl`, control `rounded-md`. | 3.1.2, 3.1.3 |
| AC-5 | Nút toolbar active có nền primary nhạt, viền và chữ màu primary, `aria-pressed`. Thấy rõ ở 2 theme. | 3.1.1 |

## ⚠️ User Review Required

- **Đổi hợp đồng cùng đợt:**
  - route API `/api/v2/personal-spreadsheets` → `/api/v2/spreadsheet-personal`
  - bảng `personal_spreadsheets` → `spreadsheet_personal`
  - URL trang `/personal-spreadsheets` → `/spreadsheet-personal` (URL cũ tự chuyển hướng)

  API và Web phải deploy cùng nhau. Migration chạy khi deploy ở từng môi trường (demo, greenway, klotus).
- **Nháp sessionStorage:** đổi key sang `v2.spreadsheetPersonal.draft:*`, có đọc dự phòng key cũ một lần để không mất nháp đang mở.
- **Dán từ menu chuột phải** dùng `navigator.clipboard.readText`. Nếu trình duyệt chặn thì hiện toast "Dùng Ctrl+V để dán".
- **Ngày** giữ cách lưu là chuỗi `dd/mm/yyyy`. Hàm ngày đọc được `dd/mm/yyyy`, `yyyy-mm-dd` và số serial Excel.
- **Khối lượng:** khoảng 21 task, 10/12 → 22/12/2026, cần thêm Cycle W51 và W52.

## 🏛️ Thiết kế kỹ thuật

### Enum (giá trị chuỗi giữ nguyên để tương thích JSON đã lưu)

| Enum | Giá trị | Có ở |
|---|---|---|
| `SpreadsheetCellFormat` | general, number, currency_vnd, percent, date | API core + Web core |
| `SpreadsheetCellAlign` | left, center, right | API + Web |
| `SpreadsheetCellVerticalAlign` | top, middle, bottom | API + Web |
| `SpreadsheetBorderLineStyle` | thin, medium | API + Web |
| `SpreadsheetEditingSource` | cell, bar | Web |
| `SpreadsheetFillSeriesKind` | number, date, text-number, copy, formula | Web |
| `SpreadsheetFindScope` | values, formulas | Web |
| `SpreadsheetContextAction` | cut, copy, paste, paste-values, insert-row-above… | Web |
| `SpreadsheetStructureOp` | insert-rows, delete-rows, insert-cols, delete-cols | Web |
| `FormulaErrorCode` | `#REF!`, `#N/A`, `#VALUE!`, `#DIV/0!`, `#NAME?` | Web engine (thay chuỗi lẻ) |

### API

**`src/v2/core/spreadsheet-core/`** (base-only, theo `references/v2-module.md` mục 0, 0a, 0b):
- `enums/`: các enum ở bảng trên.
- `types/spreadsheet-sheet.types.ts`: chuyển từ module, dùng enum.
- `entities/base-spreadsheet.entity.ts`: abstract, không có `@Entity`. Cột `title`, `description`, `active_sheet_id`, `sheets`; extends `CoreSoftDeletableEntity`.
- `dto/spreadsheet-sheet.dto.ts`: tách các class validator cell/style/border/sheet khỏi `create-personal-spreadsheet.dto.ts` (231 dòng), dùng `@IsEnum`.
- `engines/spreadsheet-xlsx.engine.ts`: logic thuần của `spreadsheet-export.service.ts`. Service trong module giữ chữ ký cũ và delegate sang engine.
- `core.manifest.json`, `index.ts` (barrel).
- `SKILL.md` có bảng use case → field: cá nhân / nhóm dùng chung / mẫu báo cáo phòng ban.
- Thêm vào `LEGACY_CORE_ALLOWLIST`? Không cần: core mới phải đạt chuẩn base-only.

**`src/v2/modules/spreadsheet-personal/`**:
- `entities/spreadsheet-personal.entity.ts`: `@Entity({ name: 'spreadsheet_personal' })`, extends base, thêm `created_by` (index `IDX_spreadsheet_personal_created_by`).
- `spreadsheet-personal.service.ts` (Facade), `services/spreadsheet-personal-{query,command}.service.ts`, `services/spreadsheet-personal-export.service.ts` (mỏng).
- `helpers/` (mapper, ownership), `dto/`, `controllers/spreadsheet-personal.controller.ts` → `@Controller('api/v2/spreadsheet-personal')`, giữ `PersonalScopeGuard`.
- Đổi tên class: `PersonalSpreadsheet*` → `SpreadsheetPersonal*`.
- Spec co-located đi theo file.

**Migration** `src/db/migrations/<ts>-RenamePersonalSpreadsheetsToSpreadsheetPersonal.ts`:
- `ALTER TABLE personal_spreadsheets RENAME TO spreadsheet_personal`.
- Đổi tên PK, 2 CHECK, 2 index.
- `down` đảo ngược.

### Web

**`src/v2/core/spreadsheet-core/`** (đổi từ `core/spreadsheet`):
- `engine/`, `domain/` (+ `enums/`), `utils/`, `locales/`.
- Mới nhận thêm:
  - `components/molecules/*`: toolbar, formula-bar, formula-assist, sheet-tabs-bar.
  - `components/organisms/*`: spreadsheet-grid, spreadsheet-command-bar, spreadsheet-context-menu, spreadsheet-find-replace.
  - `hooks/*`: state, history, clipboard, draft, formula keys, point keys, structure ops, context menu, shortcut và keymap helper.
  - `utils/spreadsheetTone.ts`.
- Draft hook nhận `storageKeyPrefix` từ module, nên core không chứa tên module.
- Stories đổi title sang `Core/Spreadsheet/<Name>`.
- Barrel `@/v2/core/spreadsheet-core`.

**`src/v2/modules/spreadsheet-personal/`**:
- `api/` (client, query, mutation; endpoint `/api/v2/spreadsheet-personal`).
- `pages/spreadsheet-workspace/*`: ghép core + `WorkbookFileMenu`, `WorkspaceCommandBar`.
- `drawers/saved-spreadsheets-drawer`.
- `spreadsheetPersonal.config.ts` (prefix nháp, scope gate), locale riêng.

**Wiring:**
- PageKey `spreadsheet-personal` ở `shared/types`, `pageUrl.ts` (+ `LEGACY_SLUGS["personal-spreadsheets"]`), `appStore/constants.ts`, `v2PageRegistry.tsx`, `v2RouteConfig.ts`, `v2ShellNavigation.config.ts`, `useNavItems.tsx`, adapters, locale nav.
- Kiểm tab đã lưu trong store có pageKey cũ thì map sang pageKey mới.
- E2E đổi thành `e2e/spreadsheet-personal.e2e.mjs`, script `e2e:spreadsheet-personal`.

### Tính năng (giữ thiết kế đã chốt, đặt trong core)

- **Tone/radius:**
  - `TONE.toolActive` (nền primary 16%, viền primary 45%, `text-primary`).
  - `RADIUS.panel = rounded-xl`, `RADIUS.control = rounded-md`.
  - `SpreadsheetToolbarButton` luôn `ghost` + `RADIUS.control`.
- **Gợi ý không bị cắt:** `FormulaAssistFloating` dùng `PopoverAnchor` (`@/v2/shared/ui/popover`) và render vào `PopoverContent` portal ra body. `onOpenAutoFocus` preventDefault để giữ focus ở input.
- **Point mode:**
  - `useFormulaPointKeys` dùng lại `canInsertFormulaRef` và `insertOrReplaceRefAtCaret` (`formula-ref-edit.helper.ts`), `rangeRefText` như `useSpreadsheetGridPointer`.
  - Ô đang trỏ dùng lại highlight nét đứt sẵn có.
  - F2 đổi chế độ. Cờ `enterMode` cho ô bắt đầu sửa bằng cách gõ thẳng.
- **Chèn/xóa:** `engine/structure-edit.helper.ts` (thuần): dời cells, widths, heights, freeze, filter; viết lại tham chiếu ở mọi sheet bằng `tokenizeFormula`, giữ `$`, `#REF!`.
- **Fill handle:** `SpreadsheetFillHandle.tsx` + `spreadsheetFill.helper.ts`.
- **Tìm/thay thế:** `spreadsheet-find-replace` (V2Popover, V2Input, V2Checkbox, V2Button).
- **Phím tắt:**
  - `spreadsheetKeymap.helper.ts`, tách khỏi `useSpreadsheetGridKeys` (169 dòng).
  - `strike`; `freezeCol` (cột sticky `left`).
  - Autofit đo bằng canvas `measureText`.
- **Hàm:** `formula-functions-lookup.ts`, `formula-functions-date.ts`, `formula-catalog-extra.ts`.
- **Menu chuột phải:** `V2ContextMenu` thêm `shortcut?`; core có `SpreadsheetContextMenu` + `useSpreadsheetContextMenu`.

## 📋 Task Breakdown 3 Cấp & DoD

Ngày 10/12 → 22/12/2026, Runner Main Agent. Mỗi task: test thu hẹp + type check + giới hạn dòng.

### Phase 1: DB + API (`erp-api`)

- [ ] **1.1.1 Tạo `spreadsheet-core` (base-only)**
  - Gồm: enum, types, abstract entity, DTO con dùng chung (`@IsEnum`), xlsx engine thuần, manifest, barrel, SKILL.md có bảng use case.
  - Verify: spec cho engine và validator DTO (enum hợp lệ/không hợp lệ, `strike`, `freezeCol`).
- [ ] **1.1.2 Đổi module `personal-spreadsheets` → `spreadsheet-personal`**
  - Gồm: entity bảng mới, route, tên class, Facade/sub-service, export service delegate, `app.module.ts`, `data-source.ts`.
  - DoD: không còn chuỗi `personal-spreadsheets`/`personal_spreadsheets` trong `src` (trừ migration cũ và migration đổi tên).
  - Verify: `bunx jest src/v2/modules/spreadsheet-personal src/v2/core/spreadsheet-core --forceExit`.
- [ ] **1.1.3 Migration đổi tên bảng**
  - Chạy `SELECT current_database();` (báo anh tên DB), đếm số dòng trước, chạy migration trên `erp_demo`, rồi Gate 0 (`erp-gate-0-precheck`) đối chiếu cột, index, constraint. Đếm lại sau.
  - Verify: migration up, rồi down, rồi up đều chạy được trên DB dev; số dòng khớp.
- [ ] **1.1.4 QC API**
  - `bun .agents/skills/erp-api-structure/scripts/scan-oversized-files.ts --strict` trên 2 thư mục.
  - `bun run type:check`, eslint `--max-warnings=0`, prettier.
  - Smoke curl `GET/POST /api/v2/spreadsheet-personal` trên 10001.
  - Cập nhật skill module API (đổi thư mục) và `module-map`.

### Phase 2: Tách cấu trúc Web (`erp-web`)

- [ ] **2.1.1 `core/spreadsheet` → `core/spreadsheet-core`, chuyển UI và hook dùng chung từ module vào core**
  - DoD: core không import module và không chứa chuỗi `personal`; barrel đủ export; stories title `Core/Spreadsheet/*`.
  - Verify: vitest core + module, tsc.
- [ ] **2.1.2 Module `spreadsheet-personal` + wiring**
  - Gồm: PageKey/slug/LEGACY_SLUGS/nav/registry/locale; API client route mới; draft prefix + đọc key cũ; map tab cũ; E2E và script đổi tên.
  - Verify: test `pageUrl` (slug cũ map sang PageKey mới), `useV2ShellNavSections.test.ts`, tsc.
- [ ] **2.1.3 Enum hóa**
  - Thay literal union bằng enum ở domain, engine, hook, toolbar, `editingSource`, mã lỗi công thức.
  - DoD: `/usr/bin/grep -rnE "'(general|currency_vnd|thin|medium|cell|bar)'"` trong `spreadsheet-core` chỉ còn trong file enum.
  - Verify: vitest, tsc.

### Phase 3: Đồng nhất V2, active state

- [ ] **3.1.1 Active state toolbar** (`TONE.toolActive`, `aria-pressed`, test).
- [ ] **3.1.2 Radius 2 mức**
  - DoD: grep `rounded(-sm|-lg)?\b` trong core và module = 0, trừ `rounded-none`/`rounded-full`.
- [ ] **3.1.3 `V2Combobox` cho định dạng số và cỡ chữ (8–36)**
  - Verify: test chọn option gọi `onApplyStyle`.

### Phase 4: Thao tác Excel và hàm

- [ ] **4.1.1 Chèn/xóa dòng, cột**
  - Verify: test engine: dời `A5`, co vùng `SUM`, `#REF!`, `Sheet2!B3`, `$`, freeze/filter.
- [ ] **4.1.2 Fill handle**
  - Verify: test chuỗi số, ngày, `Mục n`, công thức, văn bản.
- [ ] **4.1.3 Tìm/thay thế (Ctrl+F, Ctrl+H)**
  - Verify: test hook + component; thay tất cả là 1 bước undo.
- [ ] **4.1.4 Phím tắt**
  - Phím: Ctrl+Shift+V, Ctrl+Enter, Ctrl+5, Ctrl+Shift+1/3/4/5.
  - Verify: test keymap.
- [ ] **4.1.5 Tự giãn cột, cố định dòng + cột** (freeze đổi thành `V2Dropdown`).
- [ ] **4.2.1 Hàm tra cứu, điều kiện, văn bản** (lỗi trả bằng `FormulaErrorCode`).
- [ ] **4.2.2 Hàm ngày + `FormulaHelpContent` theo nhóm**

### Phase 5: Công thức và menu chuột phải

- [ ] **5.1.1 Gợi ý hàm qua portal** (cả ô lẫn thanh `fx`).
- [ ] **5.1.2 Point mode + Enter mode**
  - Verify: test `=SUM(` ↓ → `B2`, ↓ → `B3`, Shift+↓ → `B3:B4`, `,` → → tham chiếu mới, F2, ô số ↓ commit.
- [ ] **5.2.1 `V2ContextMenu` thêm `shortcut`** (shared; test cũ pass; có story).
- [ ] **5.2.2 Menu chuột phải cho ô và header**
  - Verify: test "Chèn dòng phía trên" gọi op đúng vị trí.

### Phase 6: QC

- [ ] **6.1.1 Audit chuẩn**
  - `/erp-local-changes-audit` (web), scanner `--strict` (API).
  - Grep thẻ trần, `title=`, `blue-`, `rounded` lẻ, literal union.
  - `wc -l` ≤180, script quét class 0 MISSING, `bun run type:check` ở 2 repo.
- [ ] **6.2.1 E2E, skill, walkthrough**
  - E2E `e2e:spreadsheet-personal` thêm:
    1. URL cũ `/personal-spreadsheets` tự chuyển sang trang mới.
    2. Gợi ý hàm hiển thị trong viewport. Tab chọn hàm, ↓ ↓ Shift+↓ rồi `)` + Enter.
    3. Menu chuột phải → chèn dòng, công thức dời theo.
    4. Fill handle 1, 2 → 3, 4.
    5. Ctrl+H thay tất cả.
    6. `=VLOOKUP` cho kết quả đúng.
    7. Nút B active có nền khác nút không active.
    8. Lưu, rồi F5 tải lại qua route API mới.
  - Đổi thư mục skill module web và API, `/sync-agents`, `validate-agent-system.sh`.
  - AFFiNE: ghi chú pending nếu vẫn cần đăng nhập.
  - Restart API 10001 / web 5171, `SELECT current_database();`.

## Verification tổng

1. API:
   - `bunx jest src/v2/core/spreadsheet-core src/v2/modules/spreadsheet-personal --forceExit`
   - `bun run type:check`
   - scanner `--strict`
   - migration up/down/up trên `erp_demo`
2. Web:
   - `bunx vitest run src/v2/core/spreadsheet-core src/v2/modules/spreadsheet-personal src/v2/shared/components/molecules/v2-context-menu`
   - `bun run type:check`
   - eslint, prettier
3. E2E PASS trên local dev (DB `erp_demo`).
4. Anh xem tay ở 2 theme.

## ⏸️ Session Checkpoint

- **Active Task**: `None`. 21/21 task Done trên Plane (KINDU-3888 → KINDU-3910), Story KINDU-3887 Done.
- **Ghi chú**:
  - Core web import nội bộ qua `model.ts` (tránh vòng barrel).
  - Skill module web đã đổi sang `.agents/skills/modules/spreadsheet-personal`; đã chạy `/sync-agents` và `validate-agent-system.sh`.
  - Chưa commit, chưa push (Story 3, 4, 5 cùng nằm trong local changes).
  - AFFiNE chưa cập nhật (pending).
- **Hành động tiếp theo khi Resume**: anh review và test tay ở 2 theme, sau đó commit/push theo `/erp-git-workflow`. API và Web phải deploy cùng nhau; migration chạy ở từng môi trường.
