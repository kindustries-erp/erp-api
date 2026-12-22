import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Phần thay đổi hoặc giá trị của một dòng; tiền có dấu. */
export class InvoiceLineChangeDto {
  @ApiProperty()
  quantity!: number;

  @ApiProperty()
  preVatAmount!: number;

  @ApiProperty()
  totalAmount!: number;
}

export class InvoiceAdjustedLineDto {
  @ApiProperty({ format: 'uuid' })
  lineId!: string;

  @ApiProperty({ type: InvoiceLineChangeDto })
  adjustment!: InvoiceLineChangeDto;

  @ApiProperty({ type: InvoiceLineChangeDto })
  effective!: InvoiceLineChangeDto;
}

export class InvoiceUnmatchedLineDto extends InvoiceLineChangeDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  invoiceId!: string;

  @ApiProperty()
  invoiceNo!: string;

  @ApiPropertyOptional()
  description?: string;

  @ApiPropertyOptional()
  unit?: string;
}

export class InvoiceAdjustmentSourceDto {
  @ApiProperty({ format: 'uuid' })
  invoiceId!: string;

  @ApiProperty()
  invoiceNo!: string;

  @ApiPropertyOptional()
  serialNo?: string;

  @ApiProperty()
  invoiceDate!: string;

  @ApiProperty()
  totalAmount!: number;

  @ApiProperty({ description: 'Số tiền không ghi trên dòng hàng nào' })
  unspecifiedAmount!: number;
}

/** Dòng hàng của hóa đơn gốc sau các hóa đơn điều chỉnh đã ghép. */
export class InvoiceAdjustedLinesDto {
  @ApiProperty({ type: [InvoiceAdjustedLineDto] })
  lines!: InvoiceAdjustedLineDto[];

  @ApiProperty({ type: [InvoiceUnmatchedLineDto] })
  unmatched!: InvoiceUnmatchedLineDto[];

  @ApiProperty({ type: [InvoiceAdjustmentSourceDto] })
  adjustments!: InvoiceAdjustmentSourceDto[];
}
