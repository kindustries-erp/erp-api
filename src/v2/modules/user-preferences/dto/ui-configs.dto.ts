import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Validate,
  ValidateNested,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;
export const SYSTEM_TIMEZONE = 'system';

export function isValidTimezoneSetting(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 100) return false;
  if (trimmed === SYSTEM_TIMEZONE) return true;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

@ValidatorConstraint({ name: 'isValidTimezoneSetting', async: false })
export class IsValidTimezoneConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return isValidTimezoneSetting(value);
  }

  defaultMessage(): string {
    return 'timezone must be "system" or a valid IANA timezone identifier';
  }
}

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
  XL4 = '4xl',
  XL5 = '5xl',
  XL6 = '6xl',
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
      'Cỡ chữ toàn ứng dụng (xs: 11px .. xxxl: 17px, 4xl: 18px, 5xl: 19px, 6xl: 20px)',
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
    description: 'Hiển thị thanh tab điều hướng (cài đặt cá nhân)',
    example: false,
  })
  @IsOptional()
  @IsBoolean()
  showTabBar?: boolean;

  @ApiPropertyOptional({
    description: 'Cấu hình màu chủ đạo / màu phụ theo chế độ Light & Dark',
    type: ThemeColorsConfigDto,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => ThemeColorsConfigDto)
  themeColors?: ThemeColorsConfigDto;

  @ApiPropertyOptional({
    description:
      'Múi giờ hiển thị ("system" theo thiết bị hoặc tên IANA timezone hợp lệ)',
    example: SYSTEM_TIMEZONE,
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Validate(IsValidTimezoneConstraint)
  timezone?: string;
}
