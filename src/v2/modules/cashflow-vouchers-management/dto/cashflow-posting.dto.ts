import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class CashflowPostingLineDto {
  @ApiProperty({ description: 'Tài khoản kế toán (erp_chart_of_accounts)' })
  @IsUUID()
  accountId: string;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  debit: number;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  credit: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;
}

/** `POST :id/post`: hạch toán tay dòng tiền; bút toán chia bình quân theo `branchIds` của dòng. */
export class PostCashflowManagementDto {
  @ApiPropertyOptional({
    description: 'Ngày hạch toán; bỏ trống = ngày giao dịch',
  })
  @IsOptional()
  @IsDateString()
  postingDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  @ApiProperty({ type: [CashflowPostingLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CashflowPostingLineDto)
  lines: CashflowPostingLineDto[];
}
