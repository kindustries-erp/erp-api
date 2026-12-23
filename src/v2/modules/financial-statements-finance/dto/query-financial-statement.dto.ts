import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import {
  ACCOUNTING_REGIMES,
  type AccountingRegime,
} from '@/v2/modules/company-profile-management';
import {
  STATEMENT_BOOKS,
  type StatementBook,
} from '../constants/financial-statement.types';

/** Bộ lọc chung: chi nhánh, sổ, gồm chờ duyệt. */
export class StatementScopeQueryDto {
  @ApiPropertyOptional({
    description:
      'Chi nhánh; trống thì theo chi nhánh đang chọn (header), không có là toàn công ty.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: STATEMENT_BOOKS, default: 'FINANCIAL' })
  @IsOptional()
  @IsIn(STATEMENT_BOOKS)
  book?: StatementBook;

  @ApiPropertyOptional({
    default: false,
    description: 'Gồm cả bút toán chờ duyệt (xem trước)',
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  includePending?: boolean;
}

/** B01, B02 theo tháng của một năm. */
export class QueryStatementYearDto extends StatementScopeQueryDto {
  @ApiProperty({ example: 2026 })
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year: number;

  @ApiPropertyOptional({
    enum: ACCOUNTING_REGIMES,
    description: 'Chế độ kế toán; trống thì theo hồ sơ công ty',
  })
  @IsOptional()
  @IsIn(ACCOUNTING_REGIMES)
  regime?: AccountingRegime;
}

/** Bảng cân đối số phát sinh trong khoảng ngày. */
export class QueryTrialBalanceDto extends StatementScopeQueryDto {
  @ApiProperty({ example: '2026-12-01' })
  @IsDateString()
  dateFrom: string;

  @ApiProperty({ example: '2026-12-31' })
  @IsDateString()
  dateTo: string;
}
