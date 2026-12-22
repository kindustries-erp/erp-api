import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export class ExportReconciliationDto {
  @ApiProperty({ enum: ['BANK', 'CASH'] })
  @IsIn(['BANK', 'CASH'])
  sourceType: 'BANK' | 'CASH';

  @ApiPropertyOptional({ description: 'Tài khoản ngân hàng hoặc sổ quỹ' })
  @IsOptional()
  @IsUUID()
  accountId?: string;

  @ApiProperty({ example: '2026-01-01' })
  @Matches(DATE_ONLY)
  dateFrom: string;

  @ApiProperty({ example: '2026-01-31' })
  @Matches(DATE_ONLY)
  dateTo: string;
}

export class ApplyReconciliationDto {
  @ApiProperty({ type: [String], description: 'Id các thay đổi được chọn' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5000)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  changeIds: string[];
}

export class RevertReconciliationDto {
  @ApiPropertyOptional({ description: 'true = chỉ xem trước' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  dryRun?: boolean;
}

export class QueryReconciliationDto {
  @ApiPropertyOptional({ enum: ['BANK', 'CASH'] })
  @IsOptional()
  @IsIn(['BANK', 'CASH'])
  sourceType?: 'BANK' | 'CASH';

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class FileReconciliationDto {
  @ApiPropertyOptional({
    enum: ['original', 'result'],
    description:
      'original = file đã tải/upload; result = file kết quả sau khi áp dụng',
  })
  @IsOptional()
  @IsIn(['original', 'result'])
  variant?: 'original' | 'result';
}
