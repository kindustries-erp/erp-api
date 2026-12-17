import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { UiConfigsDto } from './ui-configs.dto';

export class UpdateUserPreferencesDto {
  @ApiPropertyOptional({
    description: 'Giao diện ứng dụng',
    example: 'classic-dark',
  })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  theme?: string;

  @ApiPropertyOptional({
    description: 'Ngôn ngữ hiển thị (vi, en)',
    example: 'vi',
  })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  language?: string;

  @ApiPropertyOptional({
    description:
      'Cấu hình giao diện cá nhân (font size, loading state, sidebar)',
    type: UiConfigsDto,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => UiConfigsDto)
  uiConfigs?: UiConfigsDto;
}
