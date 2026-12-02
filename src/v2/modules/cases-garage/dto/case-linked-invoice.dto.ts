import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export const LINKED_INVOICE_TYPES = ['IN', 'OUT'] as const;
export type LinkedInvoiceType = (typeof LINKED_INVOICE_TYPES)[number];

/** Một hóa đơn gắn vào phiếu. Thiếu linkType thì là hóa đơn đầu ra (OUT), như V1. */
export class CaseLinkedInvoiceItemDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  invoiceId: string;

  @ApiPropertyOptional({ enum: LINKED_INVOICE_TYPES, default: 'OUT' })
  @IsOptional()
  @IsIn(LINKED_INVOICE_TYPES)
  linkType?: LinkedInvoiceType;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** Gắn một hoặc nhiều hóa đơn vào phiếu. Hóa đơn đã gắn thì bỏ qua. */
export class CreateCaseLinkedInvoicesDto {
  @ApiProperty({ type: [CaseLinkedInvoiceItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => CaseLinkedInvoiceItemDto)
  items: CaseLinkedInvoiceItemDto[];
}
