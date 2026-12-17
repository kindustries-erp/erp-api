import type { UserPreference } from '@/v2/modules/user-preferences/entities/user-preference.entity';
import {
  isValidTimezoneSetting,
  SYSTEM_TIMEZONE,
  type ThemeColorPairDto,
  type ThemeColorsConfigDto,
  type UiConfigsDto,
  UserFontSizePreset,
  UserLoadingVariant,
} from '../dto/ui-configs.dto';
import type {
  UiConfigsResponseDto,
  UserPreferencesResponseDto,
} from '../dto/user-preferences-response.dto';

const VALID_FONT_SIZES = new Set<string>(Object.values(UserFontSizePreset));
const VALID_LOADING_VARIANTS = new Set<string>(
  Object.values(UserLoadingVariant),
);
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

function resolveHexColor(value: unknown): string | undefined {
  return typeof value === 'string' && HEX_COLOR_REGEX.test(value)
    ? value.toLowerCase()
    : undefined;
}

function resolveColorPair(raw: unknown): ThemeColorPairDto | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const src = raw as Record<string, unknown>;
  const primary = resolveHexColor(src.primary);
  const secondary = resolveHexColor(src.secondary);
  if (!primary && !secondary) return undefined;
  return {
    ...(primary ? { primary } : {}),
    ...(secondary ? { secondary } : {}),
  };
}

function resolveThemeColors(raw: unknown): ThemeColorsConfigDto | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const src = raw as Record<string, unknown>;
  const light = resolveColorPair(src.light);
  const dark = resolveColorPair(src.dark);
  if (!light && !dark) return undefined;
  return {
    ...(light ? { light } : {}),
    ...(dark ? { dark } : {}),
  };
}

function resolveFontSize(value: unknown): UserFontSizePreset {
  return typeof value === 'string' && VALID_FONT_SIZES.has(value)
    ? (value as UserFontSizePreset)
    : UserFontSizePreset.MD;
}

function resolveLoadingVariant(value: unknown): UserLoadingVariant {
  return typeof value === 'string' && VALID_LOADING_VARIANTS.has(value)
    ? (value as UserLoadingVariant)
    : UserLoadingVariant.SUPERCAR_ROAD;
}

function resolveTimezone(value: unknown): string {
  return isValidTimezoneSetting(value) ? value.trim() : SYSTEM_TIMEZONE;
}

export function normalizeUiConfigs(
  raw: Record<string, unknown> | null | undefined,
): UiConfigsResponseDto {
  const source = raw && typeof raw === 'object' ? raw : {};
  const result: UiConfigsResponseDto = {
    fontSize: resolveFontSize(source.fontSize),
    loadingVariant: resolveLoadingVariant(source.loadingVariant),
    topProgressBarEnabled:
      typeof source.topProgressBarEnabled === 'boolean'
        ? source.topProgressBarEnabled
        : true,
    timezone: resolveTimezone(source.timezone),
  };
  if (typeof source.sidebarCollapsed === 'boolean') {
    result.sidebarCollapsed = source.sidebarCollapsed;
  }
  if (typeof source.showTabBar === 'boolean') {
    result.showTabBar = source.showTabBar;
  }
  const themeColors = resolveThemeColors(source.themeColors);
  if (themeColors) {
    result.themeColors = themeColors;
  }
  return result;
}

export function mergeUiConfigs(
  current: Record<string, unknown> | null | undefined,
  patch: UiConfigsDto | undefined,
): Record<string, unknown> {
  const base = current && typeof current === 'object' ? { ...current } : {};
  if (!patch) return base;

  const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
  for (const [key, value] of entries) {
    base[key] = value;
  }
  return base;
}

export function toUserPreferencesResponse(
  entity: UserPreference,
): UserPreferencesResponseDto {
  return {
    theme: entity.theme || 'classic',
    language: entity.language || 'vi',
    uiConfigs: normalizeUiConfigs(
      entity.uiConfigs as Record<string, unknown> | undefined,
    ),
  };
}
