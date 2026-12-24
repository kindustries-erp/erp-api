import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import {
  PARTNER_SCOPE_GROUPS,
  PARTNER_SCOPE_ROLES,
  type PartnerScopeGroup,
  type PartnerScopeRole,
} from '../contracts/business-partner.contract';

/** Một phân hệ của đối tác khi tạo hoặc sửa. Gửi `scopes` là gửi toàn bộ: phân hệ không có trong mảng bị gỡ. */
export class BusinessPartnerScopeInputDto {
  @ApiProperty({ enum: PARTNER_SCOPE_GROUPS })
  @IsIn(PARTNER_SCOPE_GROUPS)
  groupKey: PartnerScopeGroup;

  @ApiPropertyOptional({ enum: PARTNER_SCOPE_ROLES, default: 'CUSTOMER' })
  @IsOptional()
  @IsIn(PARTNER_SCOPE_ROLES)
  role?: PartnerScopeRole;

  @ApiPropertyOptional({
    description: 'Tài khoản của phân hệ, ví dụ MAIN hoặc OJ của Garage',
  })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  accountKey?: string | null;

  @ApiPropertyOptional({ description: 'Mã của đối tác trong phân hệ' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  localCode?: string | null;
}

export class BusinessPartnerScopeResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ enum: PARTNER_SCOPE_GROUPS })
  groupKey: PartnerScopeGroup;

  @ApiProperty({ enum: PARTNER_SCOPE_ROLES })
  role: PartnerScopeRole;

  @ApiPropertyOptional({ nullable: true })
  accountKey: string | null;

  @ApiPropertyOptional({ nullable: true })
  localCode: string | null;
}
