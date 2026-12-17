---
name: module-config
description: Module tri thức Quản lý Cấu hình Danh mục, Thuộc tính động & Thuộc tính chung Đa Module (Dynamic Module Categories, Custom Fields & Global Attributes) trong erp-api (module-config). Chứa toàn bộ database schema (categories_management, erp_module_attribute_defs, erp_entity_attribute_values), DTOs, API endpoints, logic phân vùng module_key, Dual-Key Access, cơ chế response 3 trường (attributeValues, customAttributes, attributes), Global Attributes auto-inject và tích hợp liên module với Invoices, Bank Transactions, BOM, Production, Chứng từ kho & frontend drawer controls.
---

# 📦 Module Tri Thức: Quản lý Cấu hình Danh mục & Trường tùy chỉnh Đa Module (`module-config`)

## 1. Tổng quan Nghiệp vụ & Kiến trúc Hệ thống

Module `module-config` cung cấp nền tảng **Dynamic Custom Fields Engine (EAV - Entity-Attribute-Value)** thống nhất, tinh gọn và có khả năng scale vô hạn cho toàn bộ hệ sinh thái ERP:
1. **Thuộc tính Mặc định Hệ thống (`is_system = true`)**:
   - Khởi tạo sẵn các trường cốt lõi của từng phân hệ chuẩn hóa theo mã `category` (VD: `category` cho `INVOICE_IN`, `INVOICE_OUT`, `GOODS_RECEIPT`, `GOODS_ISSUE`, `INVENTORY_ADJUSTMENT`; cùng các thuộc tính chuyên biệt như `is_valid`, `color`, `version`, `type_production_order`).
   - Tự động map 2 chiều (Dual-Key / Alias Mapping) giữa mã chuẩn `category` và các mã alias cũ (`type_invoice_in`, `type_invoice_out`, `type_inventory_receipt`, `type_inventory_issue`, `type_inventory_adjustment`).
   - Đồng bộ danh mục `category` cho `INVOICE` / `INVOICE_IN` theo 14 nhóm chi phí Thông tư 99/2025/TT-BTC (`VF_PARTS`, `COMMERCIAL_VEHICLES`, `OEM_OTHER_PARTS`, `WORKSHOP_CONSUMABLES`, `GARAGE_SUBCONTRACT`, `GARAGE_TOOLS_EQUIPMENT`, `OFFICE_IT_FACILITIES`, `OPEX_LOGISTICS`, `OPEX_SECURITY_CLEANING`, `OPEX_BANK_FEES`, `OPEX_ADMIN`, `OPEX_LEGAL_CONSULTING`, `OPEX_IT_SOFTWARE`, `OPEX_MARKETING`).
   - Cố định trường `code` và `fieldType`, được bảo vệ an toàn chống xóa nhầm (`is_system = true`). Admin chỉ có thể đổi nhãn hiển thị (`name`, `name_en`), bật/tắt bắt buộc (`isRequired`), hoặc chỉnh sửa danh sách tùy chọn (`options`). Không được xóa các mã cốt lõi nghiệp vụ.
2. **Thuộc tính Tùy chỉnh Linh hoạt (`is_system = false`)**:
   - Cho phép Quản trị viên tự do tạo thêm các trường động mới theo nhu cầu doanh nghiệp (hỗ trợ kiểu `TEXT`, `NUMBER`, `SELECT`, `DATE`, `CHECKBOX`).
3. **Phân loại Phạm vi (Scope)**:
   - **Thuộc tính Chung Toàn Phân hệ (Global Attributes)**: `is_global = true`, `module_key_global = '<MODULE_KEY>'`, `category_id = NULL`. Tự động xuất hiện ngay trên form/drawer của phân hệ đó.
   - **Thuộc tính Theo Danh mục (Category-specific Attributes)**: `is_global = false`, gắn với `category_id`. Chỉ xuất hiện khi người dùng chọn Danh mục tương ứng.
4. **Cơ chế Dual-Key Access Pattern**:
   - Hỗ trợ truy cập giá trị bằng cả **UUID (`attrDefId`)** lẫn **Mã code (`attrCode`)** trong cùng một object `customAttributes`.
5. **Đồng nhất API Response 3 trường**:
   - Mọi entity có custom fields (Hóa đơn, Chứng từ kho, BOM, Sản xuất, Giao dịch ngân hàng...) đều trả về đồng nhất 3 trường: `attributeValues`, `customAttributes`, và `attributes`.

---

## 2. Giải thích Chi tiết Cấu trúc Response 3 Trường

Khi truy vấn chi tiết một bản ghi thực thể (VD: Phiếu nhập kho, Hóa đơn, BOM), API Backend tự động nhúng 3 trường:

```json
{
  "id": "b74a6ab7-9704-4074-920d-736639db7419",
  "receiptNo": "NK-202609005",
  "attributeValues": [
    {
      "id": "dd2bc650-649b-4da8-b9d4-782c393ba297",
      "attrDefId": "a8e8f377-fd59-48e8-8818-a75bc3171613",
      "attrCode": "type_inventory_receipt",
      "attrName": "Loại nhập kho",
      "nameEn": "Goods Receipt Type",
      "fieldType": "SELECT",
      "isSystem": true,
      "valueText": "PRODUCTION"
    }
  ],
  "customAttributes": {
    "a8e8f377-fd59-48e8-8818-a75bc3171613": "PRODUCTION",
    "type_inventory_receipt": "PRODUCTION"
  },
  "attributes": {
    "a8e8f377-fd59-48e8-8818-a75bc3171613": "PRODUCTION",
    "type_inventory_receipt": "PRODUCTION"
  }
}
```

### So sánh & Mục đích sử dụng:

| Trường | Kiểu dữ liệu | Mục đích cốt lõi | Khi nào sử dụng ở Frontend? |
| :--- | :--- | :--- | :--- |
| **`attributeValues`** | `Array<AttributeValueDetail>` *(Full Metadata)* | Chứa **toàn bộ định nghĩa + giá trị thực tế**: `attrDefId`, `attrCode`, `attrName`, `nameEn`, `fieldType`, `isSystem`, `valueText`. | Dùng khi cần **render UI động** trên Drawer/Modal (tự động render nhãn Việt/Anh, kiểu input Text/Select/Date/Checkbox mà không cần gọi thêm API config). |
| **`customAttributes`** | `Record<string, any>` *(Key-Value Map)* | Chứa **cặp Key - Value phẳng** rút gọn đại diện cho dữ liệu form của thực thể. | Dùng để **Binding Form State** (React Hook Form / Antd Form) hoặc đọc giá trị nhanh trong code (VD: `if (rec.customAttributes.type_inventory_receipt === 'PRODUCTION')`) mà không cần duyệt mảng `attributeValues.find()`. |
| **`attributes`** | `Record<string, any>` *(Alias)* | **Bí danh tương thích ngược** trỏ thẳng đến cùng đối tượng `customAttributes`. | Đảm bảo các component hoặc hook legacy trước đây đọc `record.attributes` tiếp tục hoạt động 100% không bị vỡ. |

---

## 3. Database Schema & Quan hệ Dữ liệu

```mermaid
erDiagram
    categories_management ||--o{ erp_module_attribute_defs : "has many"
    categories_management ||--o{ erp_entity_attribute_values : "scopes (optional)"
    erp_module_attribute_defs ||--o{ erp_entity_attribute_values : "defines"
    categories_management ||--o{ erp_invoices : "categorizes"
    categories_management ||--o{ erp_bank_transactions : "categorizes"
    categories_management ||--o{ erp_boms : "categorizes"
    categories_management ||--o{ erp_goods_receipts : "categorizes"
    categories_management ||--o{ erp_goods_issues : "categorizes"
    categories_management ||--o{ erp_inventory_adjustments : "categorizes"
    categories_management ||--o{ erp_inventory_items : "categorizes"
```

### A. Bảng Danh mục Module: `categories_management`

Bảng đổi tên từ `erp_module_categories` bằng migration `20261214120000`. View cùng tên cũ còn lại để script cũ đọc ghi được; code mới dùng tên mới.
| Tên cột | Kiểu dữ liệu | Nullable | Ràng buộc / Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `PK`, `gen_random_uuid()` | Khóa chính |
| `module_key` | `varchar(50)` | NO | Default `'BOM'` | Phân hệ nghiệp vụ (`'INVENTORY_ITEM'`, `'BOM'`, `'INVOICE'`, `'BANK_TXN'`, `'GOODS_RECEIPT'`, `'GOODS_ISSUE'`, `'INVENTORY_ADJUSTMENT'`) |
| `code` | `varchar(50)` | NO | Composite Unique `(module_key, code)` | Mã danh mục viết hoa (vd: `EXPENSE`, `INTERNAL`, `MOTORCYCLE`) |
| `name` | `varchar(255)` | NO | | Tên hiển thị danh mục (Fallback Tiếng Việt) |
| `name_en` | `varchar(255)` | YES | | Tên hiển thị tiếng Anh |
| `description` | `text` | YES | | Mô tả chi tiết danh mục |
| `default_debit_account_id` | `uuid` | YES | `FK -> erp_chart_of_accounts(id) ON DELETE SET NULL` | TK Nợ mặc định khi hạch toán hóa đơn theo danh mục (Dynamic Account Linking) |
| `is_active` | `boolean` | NO | Default `true` | Trạng thái kích hoạt |
| `is_deleted` | `boolean` | NO | Default `false` | Cờ xóa mềm |
| `created_at` | `timestamptz` | NO | Default `now()` | Thời điểm tạo |
| `updated_at` | `timestamptz` | NO | Default `now()` | Thời điểm cập nhật |


### B. Bảng Định nghĩa Thuộc tính: `erp_module_attribute_defs`
| Tên cột | Kiểu dữ liệu | Nullable | Ràng buộc / Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `PK`, `gen_random_uuid()` | Khóa chính |
| `category_id` | `uuid` | YES | `FK -> categories_management(id) ON DELETE CASCADE` | Danh mục sở hữu (NULL nếu `is_global = true`) |
| `is_global` | `boolean` | NO | Default `false` | Cờ xác định thuộc tính chung toàn module |
| `module_key_global` | `varchar(50)` | YES | Index `(module_key_global, code)` | Phân hệ của thuộc tính chung khi `is_global = true` |
| `code` | `varchar(100)` | NO | | Mã thuộc tính viết thường / snake_case |
| `parent_attr_code` | `varchar(100)` | YES | Default `NULL` | Mã thuộc tính cha (dùng cho thuộc tính con phụ thuộc cha, vd: `subcategory` phụ thuộc `category`) |
| `name` | `varchar(255)` | NO | | Tên thuộc tính hiển thị (Fallback Tiếng Việt) |
| `name_en` | `varchar(255)` | YES | | Tên thuộc tính Tiếng Anh |
| `field_type` | `varchar(50)` | NO | `'TEXT'`, `'NUMBER'`, `'SELECT'`, `'DATE'`, `'CHECKBOX'` | Kiểu dữ liệu thuộc tính |
| `options` | `jsonb` | YES | Array of `{ value: string, label: string, labelEn?: string, labels?: Record<string, string>, parentValue?: string, accountCode?: string, defaultDebitAccountId?: string }` | Danh sách options khi `field_type = 'SELECT'` (hỗ trợ đa ngôn ngữ, cascading theo option cha, và liên kết tài khoản kế toán tự động theo TT99) |
| `sort_order` | `int` | NO | Default `0` | Thứ tự sắp xếp trên giao diện |
| `is_system` | `boolean` | NO | Default `false` | Cờ thuộc tính mặc định hệ thống (không thể xóa) |
| `is_required` | `boolean` | NO | Default `false` | Bắt buộc nhập liệu trước khi lưu (hiển thị `*`) |
| `is_active` | `boolean` | NO | Default `true` | Trạng thái hoạt động |
| `is_deleted` | `boolean` | NO | Default `false` | Cờ xóa mềm |
| `created_at` | `timestamptz` | NO | Default `now()` | Thời điểm tạo |
| `updated_at` | `timestamptz` | NO | Default `now()` | Thời điểm cập nhật |

### C. Bảng Lưu trữ Giá trị Thực tế: `erp_entity_attribute_values`
| Tên cột | Kiểu dữ liệu | Nullable | Ràng buộc / Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `PK`, `gen_random_uuid()` | Khóa chính |
| `entity_type` | `varchar(50)` | NO | Index | Phân loại module (`'INVENTORY_ITEM'`, `'INVOICE_IN'`, `'INVOICE_OUT'`, `'GOODS_RECEIPT'`, `'GOODS_ISSUE'`, `'INVENTORY_ADJUSTMENT'`, `'BOM'`, `'PRODUCTION'`, `'BANK_TXN'`) |
| `entity_id` | `uuid` | NO | Index `(entity_type, entity_id)` | Khóa chính của bản ghi thực thể |
| `category_id` | `uuid` | YES | `FK -> categories_management(id) ON DELETE SET NULL` | ID Danh mục (NULL đối với Global Attributes) |
| `attr_def_id` | `uuid` | NO | `FK -> erp_module_attribute_defs(id) ON DELETE CASCADE` | ID Định nghĩa thuộc tính |
| `value_text` | `text` | YES | | Giá trị thực tế đã nhập |
| `created_at` | `timestamptz` | NO | Default `now()` | Thời điểm tạo |
| `updated_at` | `timestamptz` | NO | Default `now()` | Thời điểm cập nhật |

> **Ràng buộc duy nhất**: `UNIQUE (entity_type, entity_id, attr_def_id)`.

---

## 4. Cấu trúc Source Code Backend (`erp-api`)

```
src/module-config/
├── dto/
│   ├── base-entity-custom-fields.dto.ts   # Base DTO chuẩn cho mọi module kế thừa
│   ├── create-module-category.dto.ts
│   ├── update-module-category.dto.ts
│   ├── create-module-attr-def.dto.ts      # Hỗ trợ isGlobal, moduleKeyGlobal, optional categoryId
│   ├── update-module-attr-def.dto.ts
│   └── save-entity-values.dto.ts
├── entities/
│   ├── erp_module_category.entity.ts      # Entity ErpModuleCategory (categories_management)
│   ├── erp_module_attribute_def.entity.ts # Entity ErpModuleAttributeDef (erp_module_attribute_defs)
│   └── erp_entity_attribute_value.entity.ts # Entity ErpEntityAttributeValue (erp_entity_attribute_values)
├── helpers/
│   ├── entity-custom-fields.helper.ts     # Shared Helper saveInTx & enrichOne/enrichMany
│   └── entity-custom-fields.helper.spec.ts
├── services/                              # Sub-Services chuẩn theo /erp-api-structure
│   ├── module-category.service.ts         # Quản lý CRUD Danh mục
│   ├── module-attribute-def.service.ts    # Quản lý Định nghĩa thuộc tính & Options usage guard
│   └── module-entity-value.service.ts     # Quản lý Giá trị thực thể & Transactions
├── module-config.controller.ts            # Alias router ['module-config', 'bom-config']
├── module-config.service.ts               # Facade Service (< 120 LoC, Clean DI)
├── module-config.service.spec.ts
└── module-config.module.ts
```

---

## 5. Danh sách API Endpoints & RBAC Contract

Base URL: `/api/v1/module-config` (Hỗ trợ alias `/api/v1/bom-config`, yêu cầu `JwtAuthGuard`)

| Method | Endpoint | Payload / Params | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/categories` | `query: { moduleKey?: string }` | Lấy danh sách danh mục theo module (kèm thuộc tính & usageCount). Hỗ trợ alias phân hệ (`INVOICE_IN`/`INVOICE_OUT` tự động query cả `INVOICE` và khử trùng lặp theo `code`). |
| `POST` | `/categories` | `CreateModuleCategoryDto` | Tạo mới danh mục thuộc module (`moduleKey`, `code`, `name`, `description`) |
| `PATCH` | `/categories/:id` | `UpdateModuleCategoryDto` | Cập nhật thông tin danh mục |
| `DELETE` | `/categories/:id` | `id: UUID` | Xóa mềm danh mục (chặn xóa nếu đang có dữ liệu thực thể liên kết) |
| `GET` | `/global-attribute-defs` | `query: { moduleKey: string }` | Lấy danh sách thuộc tính chung (Global) của 1 module |
| `GET` | `/attribute-defs` | `query: { categoryId?: string, isGlobal?: boolean, moduleKey?: string }` | Lấy danh sách thuộc tính |
| `POST` | `/attribute-defs` | `CreateModuleAttrDefDto` | Tạo thuộc tính (`isGlobal`, `moduleKeyGlobal`, `categoryId`, `code`, `name`, `fieldType`, `options`, `isRequired`) |
| `PATCH` | `/attribute-defs/:id` | `UpdateModuleAttrDefDto` | Cập nhật thuộc tính (chặn đổi `fieldType` nếu đã có dữ liệu, chặn xóa option đang dùng) |
| `GET` | `/attribute-defs/:id/options-usage` | `id: UUID` | Lấy thống kê số lượng bản ghi đang dùng theo từng option value (`Record<string, number>`) |
| `DELETE` | `/attribute-defs/:id` | `id: UUID` | Xóa mềm thuộc tính (chặn xóa nếu thuộc tính đang được sử dụng hoặc là `is_system`) |
| `GET` | `/values/:entityType/:entityId` | `params: { entityType, entityId }` | Lấy danh mục, category attributes, global attributes và danh sách global defs của 1 thực thể |
| `PUT` | `/values/:entityType/:entityId` | `SaveEntityValuesDto` | Validate các trường `isRequired`, cập nhật `category_id` và upsert giá trị thuộc tính |

---

## 6. Shared Helper: `EntityCustomFieldsHelper`

Mọi module backend chỉ cần sử dụng [EntityCustomFieldsHelper](erp/erp-api/src/module-config/helpers/entity-custom-fields.helper.ts) để lưu và đọc dữ liệu:

### 6.1. Lưu dữ liệu trong Transaction (`saveInTx`)
```typescript
await EntityCustomFieldsHelper.saveInTx(
  manager,
  'GOODS_RECEIPT',
  receiptId,
  dto.customAttributes, // Nhận Record<string, any> với key là attrDefId hoặc attrCode
  categoryId,           // Optional category_id
);
```

### 6.2. Nhúng dữ liệu cho 1 bản ghi (`enrichOne`)
```typescript
const receipt = await this.repo.findOne({ where: { id } });
await EntityCustomFieldsHelper.enrichOne(this.dataSource, 'GOODS_RECEIPT', receipt);
// receipt sẽ được nhúng: receipt.customAttributes, receipt.attributes, receipt.attributeValues
```

### 6.3. Batch Load hiệu năng cao cho danh sách (`enrichMany`)
```typescript
const items = await queryBuilder.getMany();
await EntityCustomFieldsHelper.enrichMany(this.dataSource, 'GOODS_RECEIPT', items);
// Chạy đúng 1 SQL query duy nhất cho toàn bộ danh sách items
```

---

## 7. Scalability Blueprint: Quy trình 3 Bước Tích hợp Module Mới

Khi tạo thêm bất kỳ module mới nào (`SALES_ORDER`, `PURCHASE_ORDER`, `GARAGE_CASE`...):

### Bước 1: Kế thừa Base DTO (`erp-api`)
```typescript
import { BaseEntityCustomFieldsDto } from '../module-config/dto/base-entity-custom-fields.dto';

export class CreateSalesOrderDto extends BaseEntityCustomFieldsDto {
  // các trường nghiệp vụ khác...
}
```

### Bước 2: Tích hợp trong Service (`erp-api`)
```typescript
// Trong hàm create / update:
await EntityCustomFieldsHelper.saveInTx(manager, 'SALES_ORDER', order.id, dto.customAttributes, dto.categoryId);

// Trong hàm findOne / findAll:
await EntityCustomFieldsHelper.enrichOne(this.dataSource, 'SALES_ORDER', order);
```

### Bước 3: Đặt Component vào Drawer (`erp-web`) theo Chuẩn 3 Tầng (3-Tier Structure)

Trên giao diện Drawer 2 cột (`erp-web`), toàn bộ thông tin đối tượng và thuộc tính động được cấu trúc thành 3 Tầng đồng nhất:

```tsx
<div className="space-y-4">
  {/* Tầng 1: THÔNG TIN CHUNG (Dùng chung component GeneralInfoSection với icon-based view mode & edit mode) */}
  <EntityGeneralInfoSection
    entity={entity}
    editMode={editMode}
    branchId={form.branchId}
    onBranchChange={(val) => fieldSet("branchId", val)}
    notes={form.notes}
    onNotesChange={(val) => fieldSet("notes", val)}
  />

  {/* Tầng 2: THUỘC TÍNH MẶC ĐỊNH (System / Global Fields: is_system = true) */}
  <DrawerSection title={t("defaultAttributes", "THUỘC TÍNH MẶC ĐỊNH")} collapsible defaultCollapsed={false}>
    <DrawerField label={<span>{t("classification", "Phân loại")} <AttributeTypeBadge type="system" /></span>}>
      {editMode ? (
        <Combobox options={categoryOptions} value={form.category} onChange={...} />
      ) : (
        <div className="font-medium text-sm px-3 py-2 bg-gray-50 rounded-lg">{displayLabel}</div>
      )}
    </DrawerField>
  </DrawerSection>

  {/* Tầng 3: THUỘC TÍNH TÙY CHỈNH (ModuleEntityCustomFieldsSection: src/shared/features/custom-fields/) */}
  <ModuleEntityCustomFieldsSection
    moduleKey="SALES_ORDER"
    entityId={entity?.id}
    editMode={editMode}
    title={t("customAttributes", "THUỘC TÍNH TÙY CHỈNH")}
    globalTitle={t("globalAttributes", "THUỘC TÍNH MẶC ĐỊNH")}
    categoryId={form.categoryId}
    onCategoryChange={(catId) => fieldSet("categoryId", catId)}
    attributes={form.customAttributes}
    onAttributesChange={(attrs) => fieldSet("customAttributes", attrs)}
    globalAttributes={form.globalAttributes}
    onGlobalAttributesChange={(gAttrs) => fieldSet("globalAttributes", gAttrs)}
  />
</div>
```

---

## 8. Frontend Custom Fields Management Page (`/custom-fields`)

Trang quản lý Master Data các trường tùy chỉnh và danh mục động:
- **Location**: `src/pages/CustomFieldsPage.tsx` (ERP Web)
- **Route Key**: `custom-fields` (Đường dẫn: `/custom-fields`)
- **Kiến trúc UI**:
  - `SpreadsheetPageTemplate` với Header Domain Tabs (`ALL`, `FINANCE`, `INVENTORY`, `PRODUCTION`, `COMMERCE`, `GARAGE`).
  - Toolbar PillTabs lọc theo từng Phân hệ con (chỉ hiển thị khi đã chọn 1 Khối cụ thể, tự động ẩn khi ở tab Tất cả để giữ toolbar gọn gàng).
  - 12 Cột DataTable chuẩn hóa: STT 1-based (`#`), Khối nghiệp vụ (`domain`), Phân hệ (`moduleKey`), Mã trường (`code`), Tên hiển thị (`name`), Kiểu dữ liệu (`fieldType`), Phạm vi (`scope`), Nguồn gốc (`isSystem`), Bắt buộc (`isRequired`), Sử dụng (`usageCount`), Thứ tự (`sortOrder`), Trạng thái (`isActive`).
  - `CustomFieldFormDrawer.tsx`: StandardFormDrawer 2-columns hỗ trợ Tạo mới / Xem / Chỉnh sửa, đa ngôn ngữ VI/EN, quản lý options SELECT và tích hợp Live Preview simulator.

---

## 9. Quality Control & Testing Commands

```bash
# 1. Backend tests
cd erp/erp-api && bunx jest src/module-config

# 2. Backend CI checks (Type, Lint, Prettier)
cd erp/erp-api && bun run check:ci

# 3. Frontend Type check & Tests
cd erp/erp-web && bun run type:check && bun run test
```


---

## 10. Built-in vs Custom (Registry) & Checklist Module Mới có "Mặc định + Tùy chỉnh"

**Nguyên tắc (áp dụng từ 2026-10-14, pilot `GARAGE_CASE`):**
- **Built-in (mặc định)** = field do code sở hữu, lưu **cột typed** trên bảng thực thể (nguồn sự thật duy nhất), khai báo trong `src/module-config/registry/module-field-registry.ts` (`MODULE_FIELD_REGISTRY`). KHÔNG ghi vào EAV.
- **Custom (tùy chỉnh)** = EAV `erp_entity_attribute_values`, chỉ def `is_system = false`. Ghi bằng `StrictCustomFieldsHelper.saveInTx` (`helpers/strict-custom-fields.helper.ts`): validate theo `field_type` (NUMBER/DATE/CHECKBOX/SELECT), key lạ → 400, upsert theo def (rỗng → xóa riêng def đó, def không có trong payload giữ nguyên), bỏ qua key built-in (theo key hoặc tên cột, `isBuiltinCode`).
- `EntityCustomFieldsHelper.saveInTx` (cũ, xóa-rồi-chèn) vẫn dùng cho các module chưa có registry.
- `enrichOne`/`enrichMany`: module có registry được thêm `builtin` (từ cột) và `custom.byCode` (EAV tùy chỉnh) bên cạnh alias cũ `customAttributes`/`attributes`/`attributeValues`. **TODO dọn alias** khi mọi module chuyển xong (đã chốt giữ alias 1 release).
- `PUT /module-config/values/:entityType/:id` với module có registry → 400; ghi qua endpoint riêng của module (vd `PATCH /cases/:id/config`).

**Category `semantic_key`** (cột `categories_management.semantic_key`, migration `20261014120000`): khóa nghiệp vụ do code sở hữu (GARAGE_CASE: `GENERAL`, `INTERNAL`, `OJ`, `OTHER`, hằng `GARAGE_CASE_SEMANTIC`). Logic nghiệp vụ dựa vào `semantic_key`, KHÔNG dựa vào `code` (admin sửa tự do). Category có `semantic_key` hoặc đang được `kgara_cases` dùng → `deleteCategory` trả 409 (chỉ cho ngừng hoạt động).

**Unique def global**: partial unique index `uq_erp_module_attribute_defs_global_code (module_key_global, code) WHERE category_id IS NULL AND is_global` (migration `20261014121000`).

**RBAC** (`module-config.controller.ts`): GET giữ `JwtAuthGuard` (form các module cần dropdown); ghi category/attribute-def cần `custom_fields:manage` (resource `ErpResource.CUSTOM_FIELDS`, cấp cho role có `accounting_configs`, migration `20261014140000`); `PUT values` qua `EntityValuesPermissionGuard` (map `entityType` → resource, cần `update`; entityType lạ → `custom_fields:manage`). Ghi định nghĩa gắn `@AuditLog({ module: 'module-config', entityType: 'module_category' | 'module_attribute_def' })`.

### Checklist thêm module mới có "mặc định + tùy chỉnh"
1. Đặt field mặc định thành **cột typed** trên bảng thực thể (migration có `up()`/`down()`), không tạo def `is_system` ghi đôi vào EAV.
2. Đăng ký module trong `MODULE_FIELD_REGISTRY` (builtin; cột typed của module, không tạo def EAV cho chúng).
3. Nếu nghiệp vụ phân nhánh theo category: thêm `semantic_key` + backfill, so sánh theo `semantic_key`.
4. Service ghi: cột built-in + `StrictCustomFieldsHelper.saveInTx` trong CÙNG transaction.
5. Thêm `entityType → resource` vào `ENTITY_TYPE_RESOURCE` (`guards/entity-values-permission.guard.ts`).
6. FE đọc `builtin` / `custom.byCode`, không đọc alias cũ.
7. Cập nhật SKILL của module + mục này.
