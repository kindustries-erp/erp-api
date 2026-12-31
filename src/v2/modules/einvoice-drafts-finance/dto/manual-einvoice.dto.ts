import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { VAT_PERCENT_RATES } from '@/v2/core/engines/sinvoice';

/** Mức thuế nhập tay được; bỏ trống = không chịu thuế. */
export const MANUAL_EINVOICE_TAX_RATES = VAT_PERCENT_RATES;
const MAX_LINES = 200;

export class ManualEinvoiceBuyerDto {
  @ApiProperty({ description: 'Tên cá nhân, hoặc tên đơn vị khi có MST' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(400)
  name!: string;

  @ApiPropertyOptional({ description: 'MST 10 số, 10-3 số hoặc 12 số' })
  @IsOptional()
  @Matches(/^(\d{10}(-\d{3})?|\d{12})$/, { message: 'Mã số thuế không hợp lệ' })
  taxCode?: string | null;

  @ApiPropertyOptional({ description: 'Bắt buộc khi có MST' })
  @IsOptional()
  @IsString()
  @MaxLength(1200)
  address?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail({}, { message: 'Email không hợp lệ' })
  email?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(15)
  phone?: string | null;

  @ApiPropertyOptional({ description: 'CCCD, chỉ dùng cho cá nhân' })
  @IsOptional()
  @Matches(/^\d{9,12}$/, { message: 'Số CCCD không hợp lệ' })
  idNumber?: string | null;
}

export class ManualEinvoiceLineDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  itemCode?: string | null;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  itemName!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  unitName?: string | null;

  @ApiProperty()
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001)
  @Max(1_000_000_000)
  quantity!: number;

  @ApiProperty({ description: 'Đơn giá trước thuế' })
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001)
  @Max(1_000_000_000_000)
  unitPrice!: number;

  @ApiPropertyOptional({ enum: MANUAL_EINVOICE_TAX_RATES })
  @IsOptional()
  @IsIn(MANUAL_EINVOICE_TAX_RATES)
  taxRate?: number | null;
}

/** Nội dung hóa đơn nhập tay. */
export class ManualEinvoiceDto {
  @ApiProperty({ type: ManualEinvoiceBuyerDto })
  @IsNotEmpty()
  @ValidateNested()
  @Type(() => ManualEinvoiceBuyerDto)
  buyer!: ManualEinvoiceBuyerDto;

  @ApiProperty({ type: [ManualEinvoiceLineDto] })
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => ManualEinvoiceLineDto)
  lines!: ManualEinvoiceLineDto[];

  @ApiPropertyOptional({ description: 'Dòng ghi chú đầu bảng hàng' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export class CreateManualEinvoiceDto extends ManualEinvoiceDto {
  @ApiProperty({
    description:
      'Mã form do client sinh khi mở form; gửi lại cùng mã thì không tạo nháp thứ hai',
  })
  @IsUUID()
  documentId!: string;
}

/** Thay nháp: chỉ nháp nhập tay cần `manual`; nguồn khác lấy lại từ chứng từ. */
export class ReplaceEinvoiceDraftDto {
  @ApiPropertyOptional({ type: ManualEinvoiceDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ManualEinvoiceDto)
  manual?: ManualEinvoiceDto;
}
