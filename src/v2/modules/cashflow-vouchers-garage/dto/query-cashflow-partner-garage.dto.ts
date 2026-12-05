import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** Gợi ý đối tượng thu chi: tìm theo tên (không dấu) hoặc số tài khoản. */
export class QueryCashflowPartnerGarageDto {
  @ApiPropertyOptional({ description: 'Tên hoặc số tài khoản' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ default: 10, maximum: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  limit?: number;
}

/** Một đối tượng gợi ý; `accountNumber` null khi chỉ có tên. */
export interface CashflowPartnerGarageRow {
  id: string;
  name: string;
  payerType: string | null;
  bankBin: string | null;
  bankCode: string | null;
  accountNumber: string | null;
  accountName: string | null;
  useCount: number;
  lastUsedAt: string | null;
}
