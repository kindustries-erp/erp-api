import { ApiProperty } from '@nestjs/swagger';
import { BaseCompanyProfileResponseDto } from '@/v2/core/data/company-profile';

export class CompanyProfileResponseDto extends BaseCompanyProfileResponseDto {}

export class UploadCompanyLogoResponseDto {
  @ApiProperty()
  fileId: string;

  @ApiProperty()
  url: string;
}
