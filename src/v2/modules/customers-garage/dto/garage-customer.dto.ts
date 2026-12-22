import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { TableQueryDto } from '@/common/dto/table-query.dto';
import {
  GARAGE_PHONE_PATTERN,
  normalizeVnPhone,
} from '../helpers/garage-customer-phone';
import {
  GarageCustomerType,
  IDENTITY_NUMBER_PATTERN,
  TAX_CODE_PATTERN,
} from '../enums/garage-customer-type.enum';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
/** Chuẩn hóa SĐT về `84xxxxxxxxx`; sai định dạng thì giữ nguyên để `@Matches` báo lỗi. */
export const toGaragePhone = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? (normalizeVnPhone(value) ?? value.trim()) : value;
/** Như `toGaragePhone`, nhưng chuỗi rỗng thành `null` (khách chưa có SĐT). */
export const toOptionalGaragePhone = ({ value }: { value: unknown }) =>
  typeof value === 'string' && !value.trim() ? null : toGaragePhone({ value });
export const BIRTH_DATE_PATTERN =
  /^$|^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const GARAGE_PHONE_MESSAGE =
  'Số điện thoại cần đúng 9 số sau +84 (ví dụ +84 912 345 678)';

export class CreateGarageCustomerDto {
  @ApiProperty({ example: 'Nguyễn Văn An' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @ApiPropertyOptional({
    example: '84912345678',
    description:
      'Nhận 0912…, +84…; lưu dạng 84 + 9 số. Bỏ trống, "" hoặc null: khách chưa có SĐT',
  })
  @Transform(toOptionalGaragePhone)
  @IsOptional()
  @IsString()
  @Matches(GARAGE_PHONE_PATTERN, { message: GARAGE_PHONE_MESSAGE })
  phone?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsEmail()
  @MaxLength(255)
  email?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  address?: string | null;

  @ApiPropertyOptional({
    example: '1990-05-21',
    description: 'Ngày sinh YYYY-MM-DD, không sau hôm nay; "" hoặc null để xóa',
  })
  @IsOptional()
  @Transform(trim)
  @Matches(BIRTH_DATE_PATTERN, { message: 'Ngày sinh cần dạng YYYY-MM-DD' })
  birthDate?: string | null;

  @ApiPropertyOptional({
    enum: GarageCustomerType,
    default: GarageCustomerType.INDIVIDUAL,
    description:
      'INDIVIDUAL khách lẻ, COMPANY khách công ty, INSURER bảo hiểm, SUPPLIER nhà cung cấp, INTERNAL nội bộ, OUTSOURCE gia công ngoài. Cá nhân dùng CCCD, các loại còn lại dùng MST',
  })
  @IsOptional()
  @IsEnum(GarageCustomerType)
  customerType?: GarageCustomerType;

  @ApiPropertyOptional({
    example: '001090012345',
    description: 'CCCD 12 số, chỉ khách cá nhân; "" hoặc null để xóa',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(IDENTITY_NUMBER_PATTERN, { message: 'CCCD cần đủ 12 số' })
  identityNumber?: string | null;

  @ApiPropertyOptional({
    example: '0312345678',
    description:
      'MST 10 số hoặc 10 số-3 số, chỉ khách loại tổ chức (khác INDIVIDUAL); "" hoặc null để xóa',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(TAX_CODE_PATTERN, {
    message: 'Mã số thuế cần 10 số hoặc dạng 10 số-3 số',
  })
  taxCode?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(4000)
  notes?: string | null;
}

export class UpdateGarageCustomerDto extends PartialType(
  CreateGarageCustomerDto,
) {}

export class QueryGarageCustomerDto extends TableQueryDto {}

export class SuggestGarageCustomerDto {
  @ApiProperty({ description: 'Phần SĐT (0912, 912, +84 912…) hoặc tên' })
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  q: string;

  @ApiPropertyOptional({ default: 8 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  limit?: number;

  @ApiPropertyOptional({
    enum: GarageCustomerType,
    description:
      'Chỉ gợi ý khách thuộc loại này (vd. INSURER cho ô Bên bảo hiểm)',
  })
  @IsOptional()
  @IsEnum(GarageCustomerType)
  customerType?: GarageCustomerType;
}

export class LookupGarageCustomerDto {
  @ApiProperty({ example: '0912345678' })
  @Transform(toGaragePhone)
  @IsString()
  @Matches(GARAGE_PHONE_PATTERN, { message: GARAGE_PHONE_MESSAGE })
  phone: string;
}
