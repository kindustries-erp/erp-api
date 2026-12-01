import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsOptional } from 'class-validator';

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
}
