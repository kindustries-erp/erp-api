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
  Max,
  MaxLength,
  Min,
} from 'class-validator';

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
