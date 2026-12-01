import type { CoreUserPreference } from '@/users/entities/core-user-preference.entity';
import { UserFontSizePreset, UserLoadingVariant } from '../dto/ui-configs.dto';
import {
  mergeUiConfigs,
  normalizeUiConfigs,
  toUserPreferencesResponse,
} from './user-preferences.mapper';

describe('user-preferences.mapper', () => {
  it('fills defaults when uiConfigs is empty or contains invalid values', () => {
    expect(
      normalizeUiConfigs({
        fontSize: 'invalid',
        loadingVariant: 123,
        topProgressBarEnabled: 'nope',
      }),
    ).toEqual({
      fontSize: UserFontSizePreset.MD,
      loadingVariant: UserLoadingVariant.SUPERCAR_ROAD,
      topProgressBarEnabled: true,
    });
  });

  it('preserves valid uiConfigs values including xs, xxxl and sidebarCollapsed', () => {
    expect(
      normalizeUiConfigs({
        fontSize: UserFontSizePreset.XS,
        loadingVariant: UserLoadingVariant.GRID,
        topProgressBarEnabled: false,
        sidebarCollapsed: true,
      }),
    ).toEqual({
      fontSize: UserFontSizePreset.XS,
      loadingVariant: UserLoadingVariant.GRID,
      topProgressBarEnabled: false,
      sidebarCollapsed: true,
    });

    expect(
      normalizeUiConfigs({
        fontSize: UserFontSizePreset.XXXL,
      }).fontSize,
    ).toBe(UserFontSizePreset.XXXL);
  });

  it('merges patch into existing uiConfigs without dropping unrelated keys', () => {
    const merged = mergeUiConfigs(
      { sidebarCollapsed: true, customFlag: 'keep' },
      { fontSize: UserFontSizePreset.SM, loadingVariant: undefined },
    );
    expect(merged).toEqual({
      sidebarCollapsed: true,
      customFlag: 'keep',
      fontSize: UserFontSizePreset.SM,
    });
  });

  it('maps CoreUserPreference entity to UserPreferencesResponseDto', () => {
    const entity = {
      id: 'pref-1',
      userId: 'user-1',
      theme: 'midnight',
      language: 'en',
      tableConfigs: {},
      uiConfigs: { fontSize: 'lg', topProgressBarEnabled: false },
      createdAt: new Date(),
      updatedAt: new Date(),
    } as CoreUserPreference;

    expect(toUserPreferencesResponse(entity)).toEqual({
      theme: 'midnight',
      language: 'en',
      uiConfigs: {
        fontSize: UserFontSizePreset.LG,
        loadingVariant: UserLoadingVariant.SUPERCAR_ROAD,
        topProgressBarEnabled: false,
      },
    });
  });
});
