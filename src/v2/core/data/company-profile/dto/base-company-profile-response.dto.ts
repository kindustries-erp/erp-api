import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { CompanyProfileContract } from '../contracts/company-profile.contract';

export class BaseCompanyProfileResponseDto implements CompanyProfileContract {
  @ApiProperty()
  id: string;

  @ApiProperty()
  companyName: string;

  @ApiPropertyOptional({ nullable: true })
  shortName: string | null;

  @ApiPropertyOptional({ nullable: true })
  taxCode: string | null;

  @ApiPropertyOptional({ nullable: true })
  address: string | null;

  @ApiPropertyOptional({ nullable: true })
  mobiPhone: string | null;

  @ApiPropertyOptional({ nullable: true })
  email: string | null;

  @ApiPropertyOptional({ nullable: true })
  note: string | null;

  @ApiPropertyOptional({ nullable: true })
  logo: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Logo cho bản in, PDF, Excel; null là dùng `logo`',
  })
  documentLogo: string | null;

  @ApiProperty({ type: 'object', additionalProperties: true })
  extraData: Record<string, unknown>;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}
