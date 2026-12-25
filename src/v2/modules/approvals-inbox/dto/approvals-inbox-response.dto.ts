import { ApiProperty } from '@nestjs/swagger';
import { PaginationMetaDto } from '@/common/dto/pagination-meta.dto';
import { ApprovalInboxDocType } from '../config/approvals-inbox.config';

/** Một chứng từ đang chờ người xem duyệt. */
export class ApprovalInboxItemDto {
  @ApiProperty({ enum: ApprovalInboxDocType })
  docType: string;

  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ nullable: true, type: String, example: 'PR-0012' })
  docNo: string | null;

  @ApiProperty({ nullable: true, type: String })
  summary: string | null;

  @ApiProperty({ nullable: true, type: Number })
  amount: number | null;

  @ApiProperty({ nullable: true, type: String, format: 'uuid' })
  requesterId: string | null;

  @ApiProperty({
    nullable: true,
    type: String,
    description: 'Tên người gửi; null khi bút toán do hệ thống dựng',
  })
  requesterName: string | null;

  @ApiProperty({ nullable: true, type: String, format: 'uuid' })
  branchId: string | null;

  @ApiProperty({ nullable: true, type: String })
  branchName: string | null;

  @ApiProperty({ format: 'date-time' })
  submittedAt: string;

  @ApiProperty({
    nullable: true,
    type: String,
    format: 'uuid',
    description: 'Người duyệt được chỉ định; null khi duyệt theo quyền',
  })
  approverId: string | null;
}

/** Dữ liệu phụ của danh sách hộp duyệt. */
export class ApprovalInboxListExtraDto {
  @ApiProperty({
    enum: ApprovalInboxDocType,
    isArray: true,
    description:
      'Loại có nhiều chứng từ chờ hơn giới hạn của một nguồn: danh sách chỉ hiện các dòng mới nhất',
  })
  truncatedTypes: string[];

  @ApiProperty({ example: 200, description: 'Giới hạn số dòng của một nguồn' })
  sourceLimit: number;
}

export class ApprovalInboxListResponseDto {
  @ApiProperty({ type: [ApprovalInboxItemDto] })
  items: ApprovalInboxItemDto[];

  @ApiProperty({ type: PaginationMetaDto })
  pagination: PaginationMetaDto;

  @ApiProperty({ type: ApprovalInboxListExtraDto })
  extraData: ApprovalInboxListExtraDto;
}

/** Số chứng từ đang chờ người xem duyệt. */
export class ApprovalInboxCountResponseDto {
  @ApiProperty({ example: 5 })
  total: number;

  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'number' },
    example: { GARAGE_PROCUREMENT_REQUEST: 2, JOURNAL_ENTRY: 3 },
    description: 'Số theo loại; chỉ có loại người xem được quyền duyệt',
  })
  byType: Record<string, number>;

  @ApiProperty({
    enum: ApprovalInboxDocType,
    isArray: true,
    description: 'Các loại người xem được quyền duyệt; rỗng thì ẩn hộp duyệt',
  })
  types: string[];
}
