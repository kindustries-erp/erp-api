import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  JOURNAL_ORIGINS,
  JOURNAL_SOURCE_TYPES,
  JOURNAL_STATUSES,
  type JournalOrigin,
  type JournalSourceType,
  type JournalStatus,
  type PostingWarningCode,
} from '@/v2/core/flows/posting';

export class JournalEntryLineResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() accountId: string;
  @ApiPropertyOptional() accountCode: string | null;
  @ApiPropertyOptional() accountName: string | null;
  @ApiPropertyOptional() branchId: string | null;
  @ApiPropertyOptional({
    enum: [0, 1],
    nullable: true,
    description: '1 có hóa đơn, 0 không hóa đơn, null chưa xác định',
  })
  invoiceFlag: number | null;
  @ApiProperty() debit: number;
  @ApiProperty() credit: number;
  @ApiPropertyOptional() description: string | null;
}

export class JournalEntryResponseDto {
  @ApiProperty() id: string;
  @ApiPropertyOptional() entryNo: string | null;
  @ApiProperty({ enum: JOURNAL_SOURCE_TYPES }) sourceType: JournalSourceType;
  @ApiPropertyOptional() sourceId: string | null;
  @ApiProperty({ enum: JOURNAL_STATUSES }) status: JournalStatus;
  @ApiProperty({ enum: JOURNAL_ORIGINS }) origin: JournalOrigin;
  @ApiProperty() manuallyEdited: boolean;
  @ApiProperty() isStale: boolean;
  @ApiProperty() entryDate: string;
  @ApiPropertyOptional() documentDate: string | null;
  @ApiPropertyOptional() description: string | null;
  @ApiPropertyOptional() subjectName: string | null;
  @ApiPropertyOptional() reference: string | null;
  @ApiProperty() totalAmount: number;
  @ApiProperty({ type: [String] }) branchIds: string[];
  @ApiProperty({ type: [String] }) warnings: PostingWarningCode[];
  @ApiPropertyOptional() statusReason: string | null;
  @ApiPropertyOptional() approvedAt: Date | null;
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;
  @ApiPropertyOptional({ type: [JournalEntryLineResponseDto] })
  lines?: JournalEntryLineResponseDto[];
}
