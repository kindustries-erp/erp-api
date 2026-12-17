import type { UserPreference } from '@/v2/modules/user-preferences/entities/user-preference.entity';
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
        timezone: 'Mars/Olympus',
      }),
    ).toEqual({
      fontSize: UserFontSizePreset.MD,
      loadingVariant: UserLoadingVariant.SUPERCAR_ROAD,
      topProgressBarEnabled: true,
      timezone: 'system',
    });
  });

  it('preserves valid uiConfigs values including xs, xxxl, timezone and sidebarCollapsed', () => {
    expect(
      normalizeUiConfigs({
        fontSize: UserFontSizePreset.XS,
        loadingVariant: UserLoadingVariant.GRID,
        topProgressBarEnabled: false,
        sidebarCollapsed: true,
        timezone: 'Asia/Tokyo',
      }),
    ).toEqual({
      fontSize: UserFontSizePreset.XS,
      loadingVariant: UserLoadingVariant.GRID,
      topProgressBarEnabled: false,
      sidebarCollapsed: true,
      timezone: 'Asia/Tokyo',
    });

    expect(
      normalizeUiConfigs({
        fontSize: UserFontSizePreset.XXXL,
        themeColors: {
          light: { primary: '#14B8A6', secondary: 'invalid' },
          dark: { primary: '#2DD4BF' },
        },
      }),
    ).toMatchObject({
      fontSize: UserFontSizePreset.XXXL,
      themeColors: {
        light: { primary: '#14b8a6' },
        dark: { primary: '#2dd4bf' },
      },
    });
  });

  it('returns showTabBar only when it is stored as a boolean', () => {
    expect(normalizeUiConfigs({ showTabBar: true }).showTabBar).toBe(true);
    expect(normalizeUiConfigs({ showTabBar: false }).showTabBar).toBe(false);
    expect(normalizeUiConfigs({}).showTabBar).toBeUndefined();
    expect(
      normalizeUiConfigs({ showTabBar: 'yes' as unknown as boolean })
        .showTabBar,
    ).toBeUndefined();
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

  it('maps UserPreference entity to UserPreferencesResponseDto', () => {
    const entity = {
      id: 'pref-1',
      userId: 'user-1',
      theme: 'midnight',
      language: 'en',
      tableConfigs: {},
      uiConfigs: { fontSize: 'lg', topProgressBarEnabled: false },
      createdAt: new Date(),
      updatedAt: new Date(),
    } as UserPreference;

    expect(toUserPreferencesResponse(entity)).toEqual({
      theme: 'midnight',
      language: 'en',
      uiConfigs: {
        fontSize: UserFontSizePreset.LG,
        loadingVariant: UserLoadingVariant.SUPERCAR_ROAD,
        topProgressBarEnabled: false,
        timezone: 'system',
      },
    });
  });
});
