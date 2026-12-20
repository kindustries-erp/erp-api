import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export const INVOICE_RELATION_ROLES = [
  'REPLACES',
  'ADJUSTS',
  'REPLACED_BY',
  'ADJUSTED_BY',
] as const;
export type InvoiceRelationRole = (typeof INVOICE_RELATION_ROLES)[number];

/** Hóa đơn liên quan. Không có `id` nghĩa là hóa đơn gốc chưa có trong hệ thống. */
export class InvoiceRelationDto {
  @ApiProperty({ enum: INVOICE_RELATION_ROLES })
  role!: InvoiceRelationRole;

  @ApiPropertyOptional()
  id?: string;

  @ApiProperty()
  invoiceNo!: string;

  @ApiPropertyOptional()
  serialNo?: string;

  @ApiPropertyOptional()
  invoiceDate?: string;

  @ApiPropertyOptional()
  totalAmount?: number;

  @ApiPropertyOptional()
  taxInvoiceStatus?: number;

  /** Id lần ghép điều chỉnh; không có nghĩa là hóa đơn điều chỉnh này chưa được ghép. */
  @ApiPropertyOptional({ format: 'uuid' })
  matchId?: string;
}
