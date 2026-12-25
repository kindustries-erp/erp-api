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

/** Bút toán cùng chứng từ ở sổ còn lại. */
export class JournalEntrySiblingDto {
  @ApiProperty() id: string;
  @ApiPropertyOptional() entryNo: string | null;
  @ApiProperty({ enum: JOURNAL_STATUSES }) status: JournalStatus;
  @ApiPropertyOptional() invoiceFlag: number | null;
  @ApiProperty() totalAmount: number;
  /** Dòng của bút toán cặp, chỉ có ở API chi tiết để vẽ sơ đồ của sổ còn lại. */
  @ApiPropertyOptional({ type: [JournalEntryLineResponseDto] })
  lines?: JournalEntryLineResponseDto[];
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
  /** Sổ của bút toán: 1 có hóa đơn, 0 không hóa đơn, null chưa rõ. */
  @ApiPropertyOptional() invoiceFlag: number | null;
  @ApiProperty({ type: [String] }) branchIds: string[];
  @ApiProperty({ type: [String] }) warnings: PostingWarningCode[];
  @ApiPropertyOptional() statusReason: string | null;
  @ApiPropertyOptional() approvedAt: Date | null;
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;
  @ApiPropertyOptional({ type: [JournalEntryLineResponseDto] })
  lines?: JournalEntryLineResponseDto[];
  /** Bút toán cặp của cùng chứng từ (còn sống), không gồm chính nó. */
  @ApiPropertyOptional({ type: [JournalEntrySiblingDto] })
  siblings?: JournalEntrySiblingDto[];
}
