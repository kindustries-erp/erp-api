import { ApiProperty } from '@nestjs/swagger';

import { PaginationMetaDto } from '@/common/dto/pagination-meta.dto';
import {
  SUMMARIES_SWAGGER_SCHEMA,
  SummaryMetricDto,
} from '@/common/dto/summary-metric.dto';

export class InvoiceDebtMemberDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ nullable: true, type: String })
  taxCode!: string | null;

  @ApiProperty({ nullable: true, type: String })
  partnerName!: string | null;

  @ApiProperty()
  ledgerBalance!: number;

  @ApiProperty()
  balanceAmount!: number;
}

export class InvoiceDebtRowDto {
  @ApiProperty({
    description:
      'MST; `NAME:<tên>` khi hóa đơn không có MST; `PARTNER:<id>` khi đối tác không có MST; `UNASSIGNED` là dòng sổ cái chưa gắn đối tượng',
  })
  id!: string;

  @ApiProperty({ nullable: true, type: String })
  taxCode!: string | null;

  @ApiProperty({ nullable: true, type: String })
  partnerName!: string | null;

  @ApiProperty()
  invoiceCount!: number;

  @ApiProperty({ description: 'Tổng hóa đơn sau điều chỉnh' })
  totalAmount!: number;

  @ApiProperty({ description: 'Đã thu hoặc đã trả qua cấn trừ còn hiệu lực' })
  paidAmount!: number;

  @ApiProperty({ description: 'Còn phải thu hoặc phải trả theo hóa đơn' })
  balanceAmount!: number;

  @ApiProperty({ nullable: true, type: String })
  partnerId!: string | null;

  @ApiProperty({ description: 'Phát sinh Nợ trên 131 hoặc 331' })
  ledgerDebit!: number;

  @ApiProperty({ description: 'Phát sinh Có trên 131 hoặc 331' })
  ledgerCredit!: number;

  @ApiProperty({
    description:
      'Số dư sổ cái: phải thu = Nợ trừ Có của 131, phải trả = Có trừ Nợ của 331; gồm bút toán chờ duyệt và đã duyệt',
  })
  ledgerBalance!: number;

  @ApiProperty({ description: 'Phần số dư có hóa đơn (Y=1)' })
  ledgerBalanceY1!: number;

  @ApiProperty({ description: 'Phần số dư không hóa đơn (Y=0)' })
  ledgerBalanceY0!: number;

  @ApiProperty({ description: 'Phần số dư thuộc bút toán chờ duyệt' })
  pendingBalance!: number;

  @ApiProperty({ description: 'Số dư sổ cái trừ còn lại theo hóa đơn' })
  differenceAmount!: number;

  @ApiProperty({ description: 'Số đối tác của nhóm liên kết; 1 khi không gộp' })
  memberCount!: number;

  @ApiProperty({
    nullable: true,
    type: () => [InvoiceDebtMemberDto],
    description:
      'Các dòng công nợ đã gộp vào dòng nhóm; null khi không phải dòng nhóm',
  })
  members!: InvoiceDebtMemberDto[] | null;

  @ApiProperty({ nullable: true, type: Number })
  maxAgingDays!: number | null;

  @ApiProperty({ nullable: true, type: String })
  lastInvoiceDate!: string | null;
}

export class InvoiceDebtListResponseDto {
  @ApiProperty({ type: [InvoiceDebtRowDto] })
  items!: InvoiceDebtRowDto[];

  @ApiProperty({ type: () => PaginationMetaDto })
  pagination!: PaginationMetaDto;

  @ApiProperty(SUMMARIES_SWAGGER_SCHEMA)
  summaries!: Record<string, SummaryMetricDto | null>;
}

export class LedgerDebtLineDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  entryId!: string;

  @ApiProperty({ nullable: true, type: String })
  entryNo!: string | null;

  @ApiProperty({ nullable: true, type: String })
  entryDate!: string | null;

  @ApiProperty({ description: 'PENDING là chờ duyệt, POSTED là đã duyệt' })
  status!: string;

  @ApiProperty({ nullable: true, type: String })
  sourceType!: string | null;

  @ApiProperty({ nullable: true, type: String })
  sourceId!: string | null;

  @ApiProperty({ nullable: true, type: String })
  description!: string | null;

  @ApiProperty()
  accountCode!: string;

  @ApiProperty({ description: '1 là có hóa đơn, 0 là không hóa đơn' })
  invoiceFlag!: number;

  @ApiProperty()
  debit!: number;

  @ApiProperty()
  credit!: number;

  @ApiProperty({ nullable: true, type: String })
  branchId!: string | null;
}

export class LedgerDebtLinesResponseDto {
  @ApiProperty({ type: [LedgerDebtLineDto] })
  items!: LedgerDebtLineDto[];

  @ApiProperty({ type: () => PaginationMetaDto })
  pagination!: PaginationMetaDto;
}
