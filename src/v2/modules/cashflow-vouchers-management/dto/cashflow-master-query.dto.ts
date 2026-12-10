import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

/** Kỳ tính số dư cho danh sách tài khoản NH / sổ quỹ. */
export class QueryCashflowMasterDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ description: 'YYYY-MM-DD' })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({ description: 'YYYY-MM-DD' })
  @IsOptional()
  @IsDateString()
  endDate?: string;
}

export class QueryBankAccountBalancesDto {
  @IsUUID()
  bankAccountId: string;
}

export class QueryCashBookBalancesDto {
  @IsUUID()
  cashBookId: string;
}

export class QueryStatementFilesDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  bankAccountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  cashBookId?: string;
}

/** Trường form kèm file khi `POST import` (multipart). */
export class ImportCashflowStatementDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  bankAccountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  cashBookId?: string;

  @ApiPropertyOptional({
    description:
      'Chi nhánh gán cho dòng mới; bỏ trống thì lấy chi nhánh đang chọn',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}
