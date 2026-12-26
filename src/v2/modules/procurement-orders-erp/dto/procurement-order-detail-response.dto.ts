import { ApiProperty } from '@nestjs/swagger';
import { PaginationMetaDto } from '@/common/dto/pagination-meta.dto';
import {
  SUMMARIES_SWAGGER_SCHEMA,
  SummaryMetricDto,
} from '@/common/dto/summary-metric.dto';
import {
  ProcurementOrderLineResponseDto,
  ProcurementOrderResponseDto,
} from '@/v2/core/data/procurement-orders/dto/procurement-order-response.dto';
import { ASSET_CLASSES, type AssetClass } from '../helpers/asset-lines.rules';

export class ProcurementOrderErpAcceptanceDto {
  @ApiProperty() id: string;
  @ApiProperty() orderLineId: string;
  @ApiProperty() qty: number;
  @ApiProperty({ nullable: true, description: 'Giá gốc ghi tăng của lần nhận' })
  amount: number | null;
  @ApiProperty({ enum: ['PENDING', 'NONE'] })
  invoiceStatus: 'PENDING' | 'NONE';
  @ApiProperty() acceptedAt: Date;
  @ApiProperty({ nullable: true }) note: string | null;
  @ApiProperty() isVoided: boolean;
}

export class ProcurementOrderErpLineDto extends ProcurementOrderLineResponseDto {
  @ApiProperty({ nullable: true, enum: ASSET_CLASSES })
  assetClass: AssetClass | null;
  @ApiProperty({ nullable: true }) assetCategoryId: string | null;
}

/** Response đơn mua chung: lõi PO cộng chi nhánh, hóa đơn và các lần nhận. */
export class ProcurementOrderErpResponseDto extends ProcurementOrderResponseDto {
  @ApiProperty({ nullable: true }) branchId: string | null;
  @ApiProperty({ nullable: true }) branchName: string | null;
  @ApiProperty() paymentStatus: string;
  @ApiProperty({ nullable: true }) supplierInvoiceNo: string | null;
  @ApiProperty({ nullable: true }) supplierInvoiceId: string | null;
  @ApiProperty({ nullable: true }) issuedAt: Date | null;
  @ApiProperty({ type: [ProcurementOrderErpLineDto] })
  declare lines: ProcurementOrderErpLineDto[];
  @ApiProperty({ type: [ProcurementOrderErpAcceptanceDto] })
  acceptances: ProcurementOrderErpAcceptanceDto[];
}

export class ProcurementOrderErpListResponseDto {
  @ApiProperty({ type: () => [ProcurementOrderErpResponseDto] })
  items: ProcurementOrderErpResponseDto[];
  @ApiProperty({ type: () => PaginationMetaDto })
  pagination: PaginationMetaDto;
  @ApiProperty(SUMMARIES_SWAGGER_SCHEMA)
  summaries: Record<string, SummaryMetricDto | null>;
}
