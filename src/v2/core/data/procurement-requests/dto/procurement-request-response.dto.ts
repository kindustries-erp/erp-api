import { ApiProperty } from '@nestjs/swagger';
import { ApprovalSummaryDto } from '@/v2/core/engines/approval/dto/approval-summary.dto';

export class PurchaseRequestLineResponseDto {
  @ApiProperty() id: string;
  @ApiProperty({ type: 'object', additionalProperties: true })
  extraData: Record<string, unknown>;
  @ApiProperty() lineNo: number;
  @ApiProperty({ enum: ['GOODS', 'SERVICE', 'EXPENSE'] }) lineType:
    | 'GOODS'
    | 'SERVICE'
    | 'EXPENSE';
  @ApiProperty({ nullable: true }) itemId: string | null;
  @ApiProperty({ nullable: true }) itemCode: string | null;
  @ApiProperty({ nullable: true }) itemName: string | null;
  @ApiProperty({ nullable: true }) description: string | null;
  @ApiProperty() qtyRequested: number;
  @ApiProperty() qtyOrdered: number;
  @ApiProperty({ nullable: true }) estUnitPrice: number | null;
  @ApiProperty({ nullable: true }) estAmount: number | null;
  @ApiProperty({ nullable: true }) notes: string | null;
}

/** PO đã sinh từ đề nghị này (chỉ điền ở danh sách, bỏ qua PO đã xóa mềm). */
export class RelatedOrderDto {
  @ApiProperty() id: string;
  @ApiProperty() orderNo: string;
  @ApiProperty() status: string;
}

export class PurchaseRequestResponseDto {
  @ApiProperty() id: string;
  @ApiProperty({ type: 'object', additionalProperties: true })
  extraData: Record<string, unknown>;
  @ApiProperty() requestNo: string;
  @ApiProperty() requestDate: string;
  @ApiProperty({ nullable: true }) neededDate: string | null;
  @ApiProperty({ nullable: true }) title: string | null;
  @ApiProperty({ nullable: true }) requesterEmployeeId: string | null;
  @ApiProperty() status: string;
  @ApiProperty() orderingStatus: string;
  @ApiProperty() estimatedTotal: number;
  @ApiProperty({ nullable: true }) remarks: string | null;
  @ApiProperty({ nullable: true, description: 'Id người tạo' })
  createdBy: string | null;
  @ApiProperty({ nullable: true, description: 'Email người tạo' })
  createdByEmail: string | null;
  @ApiProperty({ type: ApprovalSummaryDto })
  approval: ApprovalSummaryDto;
  @ApiProperty({ type: [PurchaseRequestLineResponseDto] })
  lines: PurchaseRequestLineResponseDto[];
  @ApiProperty({
    type: [RelatedOrderDto],
    required: false,
    description: 'Chỉ có ở danh sách',
  })
  relatedOrders?: RelatedOrderDto[];
}

/** Một dòng gợi ý khi tạo PO từ PR: phần số lượng còn lại chưa đặt. */
export class PurchaseRequestPoDraftLineDto {
  @ApiProperty() requestLineId: string;
  @ApiProperty() lineNo: number;
  @ApiProperty({ enum: ['GOODS', 'SERVICE', 'EXPENSE'] }) lineType:
    | 'GOODS'
    | 'SERVICE'
    | 'EXPENSE';
  @ApiProperty({ nullable: true }) itemId: string | null;
  @ApiProperty({ nullable: true }) itemCode: string | null;
  @ApiProperty({ nullable: true }) itemName: string | null;
  @ApiProperty({ nullable: true }) description: string | null;
  @ApiProperty() qtyRemaining: number;
  @ApiProperty({ nullable: true }) estUnitPrice: number | null;
}

/** Bản nháp PO điền sẵn từ PR đã duyệt. Chỉ đọc, chưa tạo gì trong DB. */
export class PurchaseRequestPoDraftDto {
  @ApiProperty() requestId: string;
  @ApiProperty() requestNo: string;
  @ApiProperty({ type: [PurchaseRequestPoDraftLineDto] })
  lines: PurchaseRequestPoDraftLineDto[];
}
