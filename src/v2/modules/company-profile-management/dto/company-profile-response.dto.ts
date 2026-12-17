import { ApiProperty } from '@nestjs/swagger';
import { BaseCompanyProfileResponseDto } from '@/v2/core/company-profile-core';

export class CompanyProfileResponseDto extends BaseCompanyProfileResponseDto {}

export class UploadCompanyLogoResponseDto {
  @ApiProperty()
  fileId: string;

  @ApiProperty()
  url: string;
}
