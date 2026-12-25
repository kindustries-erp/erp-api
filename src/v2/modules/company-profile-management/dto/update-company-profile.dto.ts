import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsUUID } from 'class-validator';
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

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'TK treo hàng mua chờ hóa đơn; gửi null để dùng lại 335',
  })
  @IsOptional()
  @IsUUID()
  purchaseAccrualAccountId?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'TK treo doanh thu chờ xuất hóa đơn; gửi null để dùng lại 3387',
  })
  @IsOptional()
  @IsUUID()
  saleAccrualAccountId?: string | null;
}
