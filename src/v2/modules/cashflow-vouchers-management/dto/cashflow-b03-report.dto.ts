import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import {
  ACCOUNTING_REGIMES,
  type AccountingRegime,
} from '@/v2/modules/company-profile-management';

/** Báo cáo B03 theo tháng của một năm. */
export class QueryCashflowB03Dto {
  @ApiProperty({ example: 2026 })
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year: number;

  @ApiPropertyOptional({
    description:
      'Chi nhánh của TK ngân hàng / sổ quỹ; trống thì theo chi nhánh đang chọn (header), không có là toàn công ty.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({
    enum: ACCOUNTING_REGIMES,
    description: 'Chế độ kế toán; trống thì theo hồ sơ công ty',
  })
  @IsOptional()
  @IsIn(ACCOUNTING_REGIMES)
  regime?: AccountingRegime;
}
