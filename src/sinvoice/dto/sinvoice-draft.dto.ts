import { Type } from 'class-transformer';
import {
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export class SinvoiceDraftLineDto {
  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  itemName?: string;

  @IsOptional()
  @IsNumber()
  quantity?: number;

  @IsOptional()
  @IsNumber()
  unitPrice?: number;

  @IsOptional()
  @IsNumber()
  taxRate?: number;
}

export class CreateSinvoiceDraftDto {
  @IsOptional()
  @IsString()
  documentNo?: string;

  @IsOptional()
  @IsString()
  buyerName?: string;

  @IsOptional()
  @IsString()
  buyerTaxCode?: string;

  @IsOptional()
  @IsString()
  buyerAddress?: string;

  @IsOptional()
  @IsString()
  buyerEmail?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  currencyCode?: string;

  @IsOptional()
  totals?: {
    totalAmountWithTax?: number;
    totalTaxAmount?: number;
  };

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SinvoiceDraftLineDto)
  lines?: SinvoiceDraftLineDto[];
}

export class ListSinvoiceDraftQueryDto {
  @IsOptional()
  page?: number;

  @IsOptional()
  pageSize?: number;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  filtersStr?: string;

  @IsOptional()
  @IsString()
  dateFrom?: string;

  @IsOptional()
  @IsString()
  dateTo?: string;

  @IsOptional()
  @IsString()
  sortKey?: string;

  @IsOptional()
  @IsString()
  sortDirection?: 'ASC' | 'DESC';
}

export class SaveSinvoiceConfigDto {
  @IsOptional()
  @IsString()
  supplierTaxCode?: string;

  @IsOptional()
  @IsString()
  username?: string;

  @IsOptional()
  @IsString()
  password?: string;

  /** `X-API-KEY` (xác thực bằng API key). Rỗng = giữ key cũ. */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  appKey?: string;

  /** `APP-KID` (xác thực bằng API key); `X-KID` là `username`. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  appKid?: string;

  @IsOptional()
  @IsString()
  apiUrl?: string;

  @IsOptional()
  @IsString()
  environment?: string;

  /** Ký hiệu mẫu hóa đơn, ví dụ `1/001`. */
  @IsOptional()
  @IsString()
  @MaxLength(20)
  templateCode?: string;

  /** Ký hiệu hóa đơn, ví dụ `C26TBV`. */
  @IsOptional()
  @IsString()
  @MaxLength(25)
  @Matches(/^[a-zA-Z0-9/]*$/, {
    message: 'Ký hiệu hóa đơn chỉ gồm chữ, số và /',
  })
  invoiceSeries?: string;

  /** Loại hóa đơn TT78, `1` = GTGT. */
  @IsOptional()
  @IsString()
  @MaxLength(10)
  invoiceType?: string;
}
