import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsOptional,
  IsUUID,
  Matches,
} from 'class-validator';

export const INVOICE_ZIP_TYPES = ['pdf', 'xml'] as const;
export type InvoiceZipType = (typeof INVOICE_ZIP_TYPES)[number];

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Chọn hóa đơn theo `ids`; không có `ids` thì theo chiều và khoảng ngày. */
export class InvoiceFilesZipDto {
  @ApiProperty({ enum: INVOICE_ZIP_TYPES, isArray: true })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsIn(INVOICE_ZIP_TYPES, { each: true })
  types!: InvoiceZipType[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsUUID(undefined, { each: true })
  ids?: string[];

  @ApiPropertyOptional({ enum: ['IN', 'OUT'] })
  @IsOptional()
  @IsIn(['IN', 'OUT'])
  direction?: 'IN' | 'OUT';

  @ApiPropertyOptional({ description: 'YYYY-MM-DD' })
  @IsOptional()
  @Matches(DATE_ONLY)
  date_from?: string;

  @ApiPropertyOptional({ description: 'YYYY-MM-DD' })
  @IsOptional()
  @Matches(DATE_ONLY)
  date_to?: string;
}

export class InvoiceFilesZipPreviewDto {
  @ApiProperty()
  invoiceCount!: number;

  @ApiProperty({ description: 'Số hóa đơn tối đa mỗi lần tải' })
  limit!: number;

  @ApiProperty()
  overLimit!: boolean;

  @ApiProperty({ description: 'Số hóa đơn có ít nhất một file đã chọn' })
  invoicesWithFiles!: number;

  @ApiProperty()
  fileCount!: number;

  @ApiProperty({ description: 'Tổng dung lượng của các file đã biết cỡ' })
  knownBytes!: number;

  @ApiProperty({ description: 'Số file chưa biết dung lượng' })
  unknownSizeCount!: number;
}
