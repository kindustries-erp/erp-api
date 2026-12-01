import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  ValidateNested,
} from 'class-validator';

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export class ThemeColorPairDto {
  @ApiPropertyOptional({
    description: 'Màu chủ đạo dạng hex (#RRGGBB)',
    example: '#14b8a6',
  })
  @IsOptional()
  @IsString()
  @Matches(HEX_COLOR_REGEX, {
    message: 'primary must be a valid 6-digit hex color (#RRGGBB)',
  })
  primary?: string;

  @ApiPropertyOptional({
    description: 'Màu phụ dạng hex (#RRGGBB)',
    example: '#64748b',
  })
  @IsOptional()
  @IsString()
  @Matches(HEX_COLOR_REGEX, {
    message: 'secondary must be a valid 6-digit hex color (#RRGGBB)',
  })
  secondary?: string;
}

export class ThemeColorsConfigDto {
  @ApiPropertyOptional({ type: ThemeColorPairDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ThemeColorPairDto)
  light?: ThemeColorPairDto;

  @ApiPropertyOptional({ type: ThemeColorPairDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ThemeColorPairDto)
  dark?: ThemeColorPairDto;
}

export enum UserFontSizePreset {
  XS = 'xs',
  SM = 'sm',
  MD = 'md',
  LG = 'lg',
  XL = 'xl',
  XXL = 'xxl',
  XXXL = 'xxxl',
}

export enum UserLoadingVariant {
  SUPERCAR_ROAD = 'supercar-road',
  TAIL_SPIN = 'tail-spin',
  THREE_DOTS = 'three-dots',
  PULSE_BARS = 'pulse-bars',
  RINGS = 'rings',
  ORBIT = 'orbit',
  GRID = 'grid',
}

export class UiConfigsDto {
  @ApiPropertyOptional({
    description:
      'Cỡ chữ toàn ứng dụng (xs: 11px, sm: 12px, md: 13px, lg: 14px, xl: 15px, xxl: 16px, xxxl: 17px)',
    enum: UserFontSizePreset,
    example: UserFontSizePreset.MD,
  })
  @IsOptional()
  @IsEnum(UserFontSizePreset)
  fontSize?: UserFontSizePreset;

  @ApiPropertyOptional({
    description: 'Kiểu hiệu ứng loading toàn ứng dụng',
    enum: UserLoadingVariant,
    example: UserLoadingVariant.SUPERCAR_ROAD,
  })
  @IsOptional()
  @IsEnum(UserLoadingVariant)
  loadingVariant?: UserLoadingVariant;

  @ApiPropertyOptional({
    description:
      'Bật/tắt thanh tiến trình tải trang trên đỉnh (TopProgressBar)',
    example: true,
  })
  @IsOptional()
  @IsBoolean()
  topProgressBarEnabled?: boolean;

  @ApiPropertyOptional({
    description: 'Trạng thái thu gọn thanh bên',
    example: false,
  })
  @IsOptional()
  @IsBoolean()
  sidebarCollapsed?: boolean;

  @ApiPropertyOptional({
    description: 'Cấu hình màu chủ đạo / màu phụ theo chế độ Light & Dark',
    type: ThemeColorsConfigDto,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => ThemeColorsConfigDto)
  themeColors?: ThemeColorsConfigDto;
}
