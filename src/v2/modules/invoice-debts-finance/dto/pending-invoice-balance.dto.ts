import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationMetaDto } from '@/common/dto/pagination-meta.dto';
import {
  INVOICE_DEBT_PARTNER_TYPES,
  type InvoiceDebtPartnerType,
} from './query-invoice-debts.dto';

export class QueryPendingInvoiceBalancesDto {
  @ApiPropertyOptional({
    enum: INVOICE_DEBT_PARTNER_TYPES,
    default: 'SUPPLIER',
    description:
      'SUPPLIER: hàng mua chờ hóa đơn (335); CUSTOMER: doanh thu chờ xuất hóa đơn (3387)',
  })
  @IsOptional()
  @IsIn(INVOICE_DEBT_PARTNER_TYPES)
  partner_type?: InvoiceDebtPartnerType;

  @ApiPropertyOptional({ description: 'Tìm theo tên hoặc MST đối tượng' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;
}

export class PendingInvoiceBalanceDto {
  @ApiProperty({ description: 'Khóa dòng: đối tượng và chi nhánh' })
  id!: string;

  @ApiProperty({ nullable: true, type: String })
  partnerId!: string | null;

  @ApiProperty({ nullable: true, type: String })
  taxCode!: string | null;

  @ApiProperty({ nullable: true, type: String })
  partnerName!: string | null;

  @ApiProperty({ nullable: true, type: String })
  branchId!: string | null;

  @ApiProperty({ nullable: true, type: String })
  branchCode!: string | null;

  @ApiProperty({ nullable: true, type: String })
  branchName!: string | null;

  @ApiProperty({
    description:
      'Số còn chờ hóa đơn; âm là hóa đơn đã tất toán nhiều hơn số treo',
  })
  balance!: number;

  @ApiProperty({ description: 'Phần thuộc bút toán chờ duyệt' })
  pendingBalance!: number;

  @ApiProperty({ nullable: true, type: String })
  firstEntryDate!: string | null;

  @ApiProperty({ nullable: true, type: String })
  lastEntryDate!: string | null;
}

export class PendingInvoiceBalanceExtraDto {
  @ApiProperty({
    nullable: true,
    type: String,
    description: 'TK treo đang dùng; null khi danh mục chưa có',
  })
  accountId!: string | null;

  @ApiProperty()
  totalBalance!: number;

  @ApiProperty()
  totalPendingBalance!: number;
}

export class PendingInvoiceBalanceListDto {
  @ApiProperty({ type: [PendingInvoiceBalanceDto] })
  items!: PendingInvoiceBalanceDto[];

  @ApiProperty({ type: () => PaginationMetaDto })
  pagination!: PaginationMetaDto;

  @ApiProperty({ type: () => PendingInvoiceBalanceExtraDto })
  extraData!: PendingInvoiceBalanceExtraDto;
}
