import { ApiProperty } from '@nestjs/swagger';
import { BaseCompanyProfileResponseDto } from '@/v2/core/data/company-profile';
import {
  ACCOUNTING_REGIMES,
  type AccountingRegime,
} from '../constants/accounting-regime.constants';

export class CompanyProfileResponseDto extends BaseCompanyProfileResponseDto {
  @ApiProperty({ enum: ACCOUNTING_REGIMES, example: 'TT133' })
  accountingRegime: AccountingRegime;
}

export class UploadCompanyLogoResponseDto {
  @ApiProperty()
  fileId: string;

  @ApiProperty()
  url: string;
}
