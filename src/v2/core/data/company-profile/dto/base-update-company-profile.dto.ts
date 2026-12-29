import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { ExtraDataField } from '../../../platform/base/dto/extra-data.decorator';

export class BaseUpdateCompanyProfileDto {
  @ApiPropertyOptional({ description: 'Tên công ty / tổ chức', maxLength: 255 })
  @IsString()
  @IsOptional()
  @MaxLength(255)
  companyName?: string;

  @ApiPropertyOptional({
    description: 'Tên viết tắt hiển thị cạnh logo',
    maxLength: 100,
  })
  @IsString()
  @IsOptional()
  @MaxLength(100)
  shortName?: string | null;

  @ApiPropertyOptional({ description: 'Mã số thuế', maxLength: 50 })
  @IsString()
  @IsOptional()
  @MaxLength(50)
  taxCode?: string | null;

  @ApiPropertyOptional({ description: 'Địa chỉ' })
  @IsString()
  @IsOptional()
  address?: string | null;

  @ApiPropertyOptional({ description: 'Số điện thoại', maxLength: 50 })
  @IsString()
  @IsOptional()
  @MaxLength(50)
  mobiPhone?: string | null;

  @ApiPropertyOptional({ description: 'Email', maxLength: 255 })
  @ValidateIf((_, v) => v !== undefined && v !== null && v !== '')
  @IsEmail()
  @MaxLength(255)
  email?: string | null;

  @ApiPropertyOptional({ description: 'Ghi chú' })
  @IsString()
  @IsOptional()
  note?: string | null;

  @ApiPropertyOptional({ description: 'URL logo trên web' })
  @IsString()
  @IsOptional()
  logo?: string | null;

  @ApiPropertyOptional({
    description: 'URL logo cho bản in, PDF, Excel; gửi null để dùng lại `logo`',
  })
  @IsString()
  @IsOptional()
  documentLogo?: string | null;

  @ExtraDataField()
  extraData?: Record<string, unknown>;
}
