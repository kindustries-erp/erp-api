import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class InvoiceOverviewFlowDto {
  @ApiProperty() count: number;
  @ApiProperty({ description: 'Tiền trước thuế' }) preVat: number;
  @ApiProperty() vat: number;
  @ApiProperty() total: number;
}

export class InvoiceOverviewTotalsDto {
  @ApiProperty({ type: InvoiceOverviewFlowDto, description: 'Bán ra' })
  out: InvoiceOverviewFlowDto;
  @ApiProperty({ type: InvoiceOverviewFlowDto, description: 'Mua vào' })
  in: InvoiceOverviewFlowDto;
}

export class InvoiceOverviewMonthDto extends InvoiceOverviewTotalsDto {
  @ApiProperty({ example: '2026-12' }) month: string;
}

export class InvoiceOverviewPartnerDto {
  @ApiPropertyOptional({ type: String, nullable: true }) taxCode: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) name: string | null;
  @ApiProperty() count: number;
  @ApiProperty({ description: 'Tiền trước thuế' }) amount: number;
}

export class InvoiceOverviewPartnersDto {
  @ApiProperty({ type: [InvoiceOverviewPartnerDto] })
  items: InvoiceOverviewPartnerDto[];
  @ApiProperty({ description: 'Phần của các đối tác ngoài danh sách' })
  others: number;
}

export class InvoiceOverviewResponseDto {
  @ApiProperty({ type: InvoiceOverviewTotalsDto })
  totals: InvoiceOverviewTotalsDto;
  @ApiPropertyOptional({ type: InvoiceOverviewTotalsDto, nullable: true })
  compare: InvoiceOverviewTotalsDto | null;
  @ApiProperty({ type: [InvoiceOverviewMonthDto] })
  months: InvoiceOverviewMonthDto[];
  @ApiProperty({ type: InvoiceOverviewPartnersDto })
  customers: InvoiceOverviewPartnersDto;
  @ApiProperty({ type: InvoiceOverviewPartnersDto })
  suppliers: InvoiceOverviewPartnersDto;
}
