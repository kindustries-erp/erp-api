import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { BaseUpdateCompanyProfileDto } from '@/v2/core/data/company-profile';
import {
  ACCOUNTING_REGIMES,
  type AccountingRegime,
} from '../constants/accounting-regime.constants';

export class UpdateCompanyProfileDto extends BaseUpdateCompanyProfileDto {
  @ApiPropertyOptional({
    enum: ACCOUNTING_REGIMES,
    description:
      'Chế độ kế toán: TT200 (Thông tư 200) hoặc TT133 (Thông tư 133)',
  })
  @IsOptional()
  @IsIn(ACCOUNTING_REGIMES, {
    message: 'accountingRegime chỉ nhận TT200 hoặc TT133',
  })
  accountingRegime?: AccountingRegime;
}
