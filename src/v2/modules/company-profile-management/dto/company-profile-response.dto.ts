import { ApiProperty } from '@nestjs/swagger';
import { BaseCompanyProfileResponseDto } from '@/v2/core/data/company-profile';
import {
  ACCOUNTING_REGIMES,
  type AccountingRegime,
} from '../constants/accounting-regime.constants';

export class CompanyProfileResponseDto extends BaseCompanyProfileResponseDto {
  @ApiProperty({ enum: ACCOUNTING_REGIMES, example: 'TT133' })
  accountingRegime: AccountingRegime;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'TK treo hàng mua chờ hóa đơn; null là dùng 335',
  })
  purchaseAccrualAccountId: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'TK treo doanh thu chờ xuất hóa đơn; null là dùng 3387',
  })
  saleAccrualAccountId: string | null;
}

export class UploadCompanyLogoResponseDto {
  @ApiProperty()
  fileId: string;

  @ApiProperty()
  url: string;
}
