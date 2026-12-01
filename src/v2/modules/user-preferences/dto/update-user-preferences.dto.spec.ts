import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateUserPreferencesDto } from './update-user-preferences.dto';
import { UserFontSizePreset, UserLoadingVariant } from './ui-configs.dto';

describe('UpdateUserPreferencesDto', () => {
  it('accepts valid fontSize, loadingVariant, and topProgressBarEnabled', async () => {
    const dto = plainToInstance(UpdateUserPreferencesDto, {
      theme: 'midnight',
      language: 'vi',
      uiConfigs: {
        fontSize: UserFontSizePreset.LG,
        loadingVariant: UserLoadingVariant.ORBIT,
        topProgressBarEnabled: false,
      },
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);

    const xsDto = plainToInstance(UpdateUserPreferencesDto, {
      uiConfigs: { fontSize: UserFontSizePreset.XS },
    });
    expect(await validate(xsDto)).toHaveLength(0);

    const xxlDto = plainToInstance(UpdateUserPreferencesDto, {
      uiConfigs: { fontSize: UserFontSizePreset.XXL },
    });
    expect(await validate(xxlDto)).toHaveLength(0);

    const xxxlDto = plainToInstance(UpdateUserPreferencesDto, {
      uiConfigs: { fontSize: UserFontSizePreset.XXXL },
    });
    expect(await validate(xxxlDto)).toHaveLength(0);

    const colorDto = plainToInstance(UpdateUserPreferencesDto, {
      uiConfigs: {
        themeColors: {
          light: { primary: '#14b8a6', secondary: '#64748b' },
          dark: { primary: '#2dd4bf', secondary: '#94a3b8' },
        },
      },
    });
    expect(await validate(colorDto)).toHaveLength(0);
  });

  it('rejects invalid hex colors in themeColors', async () => {
    const dto = plainToInstance(UpdateUserPreferencesDto, {
      uiConfigs: {
        themeColors: {
          light: { primary: 'red' },
        },
      },
    });
    const errors = await validate(dto);
    expect(errors.length).toBeGreaterThan(0);
  });

  it('rejects invalid fontSize and loadingVariant enums', async () => {
    const dto = plainToInstance(UpdateUserPreferencesDto, {
      uiConfigs: {
        fontSize: 'huge',
        loadingVariant: 'unknown-spinner',
      },
    });
    const errors = await validate(dto);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('uiConfigs');
  });

  it('rejects non-boolean topProgressBarEnabled', async () => {
    const dto = plainToInstance(UpdateUserPreferencesDto, {
      uiConfigs: {
        topProgressBarEnabled: 'yes',
      },
    });
    const errors = await validate(dto);
    expect(errors.length).toBeGreaterThan(0);
  });
});
