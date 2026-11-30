import type { CoreUserPreference } from '@/users/entities/core-user-preference.entity';
import {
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
  };
  if (typeof source.sidebarCollapsed === 'boolean') {
    result.sidebarCollapsed = source.sidebarCollapsed;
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
  entity: CoreUserPreference,
): UserPreferencesResponseDto {
  return {
    theme: entity.theme || 'classic',
    language: entity.language || 'vi',
    uiConfigs: normalizeUiConfigs(
      entity.uiConfigs as Record<string, unknown> | undefined,
    ),
  };
}
