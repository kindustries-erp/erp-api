---
name: user-preferences
description: Module V2 quản lý cấu hình giao diện người dùng (GET/PATCH /api/v2/user-preferences) lưu trong core_user_preferences.ui_configs (fontSize sm|md|lg|xl, loadingVariant 7 biến thể V2LoadingVariant, topProgressBarEnabled).
---

# Module Tri Thức: User Preferences V2 (`erp-api`)

Quản lý tùy chọn giao diện toàn ứng dụng theo từng tài khoản (`user_id`), lưu tại cột `ui_configs` (`jsonb`, `NOT NULL`, `DEFAULT '{}'::jsonb`) của bảng `core_user_preferences` (tái sử dụng entity `CoreUserPreference` trong `src/v1/modules/users/entities/core-user-preference.entity.ts` — không cần migration mới).

## 1. Cấu trúc thư mục (`src/v2/modules/user-preferences/`)

```
src/v2/modules/user-preferences/
├── controllers/
│   ├── user-preferences.controller.ts       # GET & PATCH /api/v2/user-preferences (JwtAuthGuard)
│   └── user-preferences.controller.spec.ts
├── dto/
│   ├── ui-configs.dto.ts                    # FontSizePreset, LoadingVariantPreset, UiConfigsDto
│   ├── update-user-preferences.dto.ts       # UpdateUserPreferencesDto (class-validator)
│   ├── update-user-preferences.dto.spec.ts
│   └── user-preferences-response.dto.ts     # UserPreferencesResponseDto (no entity leak)
├── helpers/
│   ├── user-preferences.mapper.ts           # Merge partial ui_configs, normalize & defaults (md / spinner / true)
│   └── user-preferences.mapper.spec.ts
├── services/
│   ├── user-preferences-query.service.ts    # Đọc ui_configs theo userId
│   ├── user-preferences-query.service.spec.ts
│   ├── user-preferences-command.service.ts  # Upsert core_user_preferences & merge partial ui_configs
│   └── user-preferences-command.service.spec.ts
├── user-preferences.service.ts              # Facade service
├── user-preferences.service.spec.ts
├── user-preferences.module.ts               # TypeOrmModule.forFeature([CoreUserPreference])
└── user-preferences.di.spec.ts              # DI verification
```

## 2. API Contract (`/api/v2/user-preferences`)

- **Auth**: Yêu cầu `JwtAuthGuard` (`@Req() req` lấy `req.user.id`). Không có token trả `401`.
- **GET `/api/v2/user-preferences`**: Trả `{ message, data: { theme, language, uiConfigs: { fontSize, loadingVariant, topProgressBarEnabled, timezone, themeColors?, sidebarCollapsed?, showTabBar? } } }`. `showTabBar` chỉ có khi đã lưu dạng boolean.. Giá trị mặc định khi chưa cấu hình: `fontSize: 'md'`, `loadingVariant: 'supercar-road'`, `topProgressBarEnabled: true`, `timezone: 'system'`.
- **PATCH `/api/v2/user-preferences`**: Nhận `{ theme?, language?, uiConfigs: Partial<UiConfigsDto> }` (`fontSize`: `'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'xxl' | 'xxxl' | '4xl' | '5xl' | '6xl'` tương ứng `12px..21px` (`md` = `14px` mặc định), `loadingVariant`: 7 biến thể `UserLoadingVariant`, `topProgressBarEnabled`: `boolean`, `timezone`: `'system'` hoặc tên IANA timezone hợp lệ, `themeColors`: `{ light?, dark? }`, `showTabBar`: `boolean`). Hợp nhất (shallow merge) vào `ui_configs` hiện có và trả DTO chuẩn hóa. Giá trị ngoài enum hoặc timezone không hợp lệ trả `400`.

## 3. Kiểm thử

- Unit tests: `bunx jest src/v2/modules/user-preferences` (7 suites, 22 tests).
- Architecture lint: `bun .agents/skills/erp-api-structure/scripts/scan-oversized-files.ts --path=src/v2/modules/user-preferences --strict`.
