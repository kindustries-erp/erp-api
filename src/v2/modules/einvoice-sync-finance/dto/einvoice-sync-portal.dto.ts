import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Đồng bộ hóa đơn từ Cổng Thuế theo khoảng ngày. `dateFrom <= dateTo` kiểm ở service. */
export class EinvoicePortalSyncDto {
  @ApiProperty({ enum: ['IN', 'OUT'] })
  @IsIn(['IN', 'OUT'])
  direction: 'IN' | 'OUT';

  @ApiProperty({ example: '2026-12-01' })
  @IsString()
  @Matches(ISO_DATE, { message: 'dateFrom phải có định dạng YYYY-MM-DD' })
  dateFrom: string;

  @ApiProperty({ example: '2026-12-31' })
  @IsString()
  @Matches(ISO_DATE, { message: 'dateTo phải có định dạng YYYY-MM-DD' })
  dateTo: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Id lượt do client sinh',
  })
  @IsOptional()
  @IsUUID()
  runId?: string;
}

/** Tải lại XML và chi tiết cho các hóa đơn còn thiếu của một chiều. */
export class EinvoiceXmlRefetchDto {
  @ApiProperty({ enum: ['IN', 'OUT'] })
  @IsIn(['IN', 'OUT'])
  direction: 'IN' | 'OUT';

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  runId?: string;
}

export class EinvoicePortalLoginDto {
  @ApiProperty({ description: 'Tên đăng nhập hoặc MST doanh nghiệp' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  username: string;

  @ApiPropertyOptional({ description: 'Bỏ trống để dùng mật khẩu đã lưu' })
  @IsOptional()
  @IsString()
  password?: string;

  @ApiProperty({ description: 'Mã captcha người dùng nhập' })
  @IsString()
  @IsNotEmpty()
  cvalue: string;

  @ApiProperty({ description: 'Key của captcha' })
  @IsString()
  @IsNotEmpty()
  ckey: string;
}

/** Lưu cấu hình Cổng Thuế (token, cookie, tài khoản). */
export class EinvoicePortalConfigDto {
  @ApiProperty()
  @IsString()
  token: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  cookies?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  username?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  password?: string;
}

export class EinvoicePortalLoginResponseDto {
  @ApiProperty()
  success: boolean;

  @ApiProperty({
    description: 'Đã có token (token lưu ở server, không trả ra)',
  })
  hasToken: boolean;

  @ApiPropertyOptional()
  message?: string;
}
