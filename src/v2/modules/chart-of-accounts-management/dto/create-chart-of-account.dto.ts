import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { ExtraDataField } from '@/v2/core/platform/base';
import { ACCOUNT_TYPES } from '@/v2/core/data/chart-of-accounts';

export class CreateChartOfAccountDto {
  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  @MaxLength(50)
  accountCode: string;

  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  @MaxLength(255)
  accountName: string;

  @ApiPropertyOptional({ enum: ACCOUNT_TYPES })
  @IsOptional()
  @IsIn(ACCOUNT_TYPES)
  accountType?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  parentId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({
    description:
      'Bật tách tài khoản theo chi nhánh và hóa đơn (mã con <gốc><XX><Y>). Tài khoản con do hệ thống sinh.',
  })
  @IsOptional()
  @IsBoolean()
  isSplit?: boolean;

  @ExtraDataField()
  extraData?: Record<string, unknown>;
}
