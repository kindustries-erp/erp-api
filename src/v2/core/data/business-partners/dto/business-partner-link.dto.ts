import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import {
  PARTNER_LINK_TYPES,
  type PartnerLinkType,
} from '../contracts/business-partner.contract';

export class CreateBusinessPartnerLinkDto {
  @ApiProperty({ description: 'Đối tác được liên kết tới' })
  @IsUUID()
  relatedPartnerId: string;

  @ApiPropertyOptional({ enum: PARTNER_LINK_TYPES, default: 'SAME_ENTITY' })
  @IsOptional()
  @IsIn(PARTNER_LINK_TYPES)
  linkType?: PartnerLinkType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** Một liên kết nhìn từ phía đối tác đang xem: `partner` là bên còn lại. */
export class BusinessPartnerLinkResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ enum: PARTNER_LINK_TYPES })
  linkType: PartnerLinkType;

  @ApiPropertyOptional({ nullable: true })
  note: string | null;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty({ type: 'object', additionalProperties: true })
  partner: {
    id: string;
    code: string;
    name: string;
    taxCode: string | null;
    partnerType: string;
  };
}
