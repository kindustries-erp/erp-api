import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

import { ExtraDataField } from '@/v2/core/platform/base/dto/extra-data.decorator';
import { OpexRecurrenceType } from '../entities/operating-expense-garage.enums';

/** numeric(18,2): tối đa 16 chữ số phần nguyên, 2 chữ số thập phân, cho phép âm (điều chỉnh giảm). */
export const OPEX_MONEY_PATTERN = /^-?\d{1,16}(\.\d{1,2})?$/;

const toMoneyString = ({ value }: { value: unknown }) =>
  typeof value === 'number' ? String(value) : value;

/**
 * DTO tạo opex garage V2. `costGroup` và `source` do server suy ra, không nhận từ client.
 * `periodStart` tính từ `periodYear`/`periodMonth`.
 */
export class CreateOperatingExpenseGarageDto {
  @ApiProperty({ example: 2026 })
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  periodYear: number;

  @ApiProperty({ example: 11 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  periodMonth: number;

  @ApiProperty({ example: 'DIEN_NUOC' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(100)
  categoryKey: string;

  @ApiProperty({ example: 'Điện nước' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(255)
  categoryName: string;

  @ApiProperty({ example: '1500000', description: 'numeric(18,2), dạng chuỗi' })
  @Transform(toMoneyString)
  @IsString()
  @Matches(OPEX_MONEY_PATTERN, { message: 'Số tiền không hợp lệ' })
  amount: string;

  @ApiPropertyOptional({ example: '0' })
  @IsOptional()
  @Transform(toMoneyString)
  @IsString()
  @Matches(OPEX_MONEY_PATTERN, { message: 'Số tiền OJ không hợp lệ' })
  ojAmount?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;

  @ApiPropertyOptional({ enum: OpexRecurrenceType })
  @IsOptional()
  @IsIn(Object.values(OpexRecurrenceType))
  recurrenceType?: OpexRecurrenceType | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  recurrenceUntilYear?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  recurrenceUntilMonth?: number | null;

  @ApiPropertyOptional({
    type: [String],
    description:
      'Chi nhánh áp dụng (branches_management.id); mảng rỗng = chưa gán',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  branchIds?: string[];

  @ExtraDataField()
  extraData?: Record<string, unknown>;
}
