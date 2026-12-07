import { ApiProperty } from '@nestjs/swagger';
import {
  ThemeColorsConfigDto,
  UserFontSizePreset,
  UserLoadingVariant,
} from './ui-configs.dto';

export class UiConfigsResponseDto {
  @ApiProperty({ enum: UserFontSizePreset, example: UserFontSizePreset.MD })
  fontSize: UserFontSizePreset;

  @ApiProperty({
    enum: UserLoadingVariant,
    example: UserLoadingVariant.SUPERCAR_ROAD,
  })
  loadingVariant: UserLoadingVariant;

  @ApiProperty({ example: true })
  topProgressBarEnabled: boolean;

  @ApiProperty({ required: false, example: false })
  sidebarCollapsed?: boolean;

  @ApiProperty({ required: false, example: false })
  showTabBar?: boolean;

  @ApiProperty({ required: false, type: ThemeColorsConfigDto })
  themeColors?: ThemeColorsConfigDto;

  @ApiProperty({ example: 'system' })
  timezone: string;
}

export class UserPreferencesResponseDto {
  @ApiProperty({ example: 'classic-dark' })
  theme: string;

  @ApiProperty({ example: 'vi' })
  language: string;

  @ApiProperty({ type: UiConfigsResponseDto })
  uiConfigs: UiConfigsResponseDto;
}
