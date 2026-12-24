import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BusinessPartnerScopeResponseDto } from './business-partner-scope.dto';

/** Hình dạng dữ liệu trả ra API. Không trả entity trực tiếp. */
export class BusinessPartnerResponseDto {
  @ApiProperty({ type: 'object', additionalProperties: true })
  extraData: Record<string, unknown>;

  @ApiProperty()
  id: string;

  @ApiPropertyOptional()
  code?: string;

  @ApiProperty()
  name: string;

  @ApiPropertyOptional()
  displayName?: string;

  @ApiProperty()
  partnerType: string;

  @ApiPropertyOptional()
  taxCode?: string;

  @ApiPropertyOptional()
  phone?: string;

  @ApiPropertyOptional()
  email?: string;

  @ApiPropertyOptional()
  address?: string;

  @ApiPropertyOptional()
  contactName?: string;

  @ApiPropertyOptional()
  status?: string;

  @ApiPropertyOptional()
  notes?: string;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

  @ApiPropertyOptional({ type: [BusinessPartnerScopeResponseDto] })
  scopes?: BusinessPartnerScopeResponseDto[];
}
