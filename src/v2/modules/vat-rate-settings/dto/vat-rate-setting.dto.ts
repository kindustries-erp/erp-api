import { ApiProperty, PartialType } from '@nestjs/swagger';
import { IsIn, IsISO8601, Matches } from 'class-validator';
import { VAT_PERCENT_RATES } from '@/v2/core/engines/sinvoice';

export class CreateVatRateSettingDto {
  @ApiProperty({ enum: VAT_PERCENT_RATES, description: 'Thuế suất (%)' })
  @IsIn(VAT_PERCENT_RATES, {
    message: `Thuế suất phải là một trong: ${VAT_PERCENT_RATES.join('%, ')}%.`,
  })
  rate: number;

  @ApiProperty({ example: '2027-01-01', description: 'Áp dụng từ ngày' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Ngày áp dụng không hợp lệ.' })
  @IsISO8601({ strict: true }, { message: 'Ngày áp dụng không hợp lệ.' })
  effectiveFrom: string;
}

export class UpdateVatRateSettingDto extends PartialType(
  CreateVatRateSettingDto,
) {}

export interface VatRateSettingResponse {
  id: string;
  rate: number;
  effectiveFrom: string;
  updatedAt: Date;
}
