import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsString } from 'class-validator';

export class QueryInvoicePartnerDebtDto {
  @ApiProperty({ enum: ['IN', 'OUT'] })
  @IsIn(['IN', 'OUT'])
  direction!: 'IN' | 'OUT';

  @ApiProperty({ description: 'MST đối tác' })
  @IsString()
  @IsNotEmpty()
  partner_tax_code!: string;
}

export class PartnerDebtTotalsDto {
  @ApiProperty()
  invoiceCount!: number;

  @ApiProperty({ description: 'Phải thu (bán ra) hoặc phải trả (mua vào)' })
  invoiced!: number;

  @ApiProperty({ description: 'Tiền đã cấn vào hóa đơn' })
  collected!: number;

  @ApiProperty()
  remaining!: number;

  @ApiPropertyOptional({
    description: 'Phần trăm; trống khi giá trị hóa đơn không dương',
  })
  collectionRate?: number;
}

export class PartnerDebtAgingDto {
  @ApiProperty()
  aging0_30!: number;

  @ApiProperty()
  aging31_60!: number;

  @ApiProperty()
  aging61_90!: number;

  @ApiProperty()
  agingOver90!: number;
}

export class PartnerDebtNoteDto {
  @ApiProperty({ description: 'Số hóa đơn' })
  count!: number;

  @ApiProperty()
  amount!: number;
}

export class PartnerDebtNotesDto {
  @ApiProperty({
    type: () => PartnerDebtNoteDto,
    description: 'Hóa đơn điều chỉnh giảm chưa ghép hết, số âm',
  })
  unmatchedReduction!: PartnerDebtNoteDto;

  @ApiProperty({
    type: () => PartnerDebtNoteDto,
    description: 'Tiền và điều chỉnh vượt giá trị hóa đơn',
  })
  overCollected!: PartnerDebtNoteDto;

  @ApiProperty({
    type: () => PartnerDebtNoteDto,
    description: 'Tiền đang gắn vào hóa đơn bị thay thế hoặc bị hủy',
  })
  inactiveInvoices!: PartnerDebtNoteDto;

  @ApiProperty({
    description:
      'Phần bù điều chỉnh chỉ có một vế trong phạm vi đối tác; bình thường bằng 0',
  })
  offsetImbalance!: number;
}

export class PartnerDebtMonthDto {
  @ApiProperty({ description: 'YYYY-MM' })
  month!: string;

  @ApiProperty({ description: 'Giá trị hóa đơn xuất trong tháng' })
  invoiced!: number;

  @ApiProperty({ description: 'Tiền về trong tháng, theo ngày dòng tiền' })
  collected!: number;

  @ApiProperty({ description: 'Lũy kế phát sinh trừ lũy kế tiền về' })
  balance!: number;

  @ApiPropertyOptional({
    description: 'Phần trăm đã thu của các hóa đơn xuất trong tháng',
  })
  collectionRate?: number;
}

export class InvoicePartnerDebtResponseDto {
  @ApiProperty({ description: 'Ngày tính tuổi nợ, YYYY-MM-DD' })
  asOf!: string;

  @ApiProperty({ type: () => PartnerDebtTotalsDto })
  totals!: PartnerDebtTotalsDto;

  @ApiProperty({ type: () => PartnerDebtAgingDto })
  aging!: PartnerDebtAgingDto;

  @ApiProperty({ type: () => PartnerDebtNotesDto })
  notes!: PartnerDebtNotesDto;

  @ApiProperty({ type: () => [PartnerDebtMonthDto] })
  months!: PartnerDebtMonthDto[];
}
