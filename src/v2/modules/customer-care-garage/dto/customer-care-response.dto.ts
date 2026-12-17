import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { PaginationMetaDto } from '@/common/dto/pagination-meta.dto';

/** Response của `api/v2/customer-care-garage`. Không trường nào chứa token Zalo. */

export class CareVoucherConfigDto {
  @ApiPropertyOptional() amount?: number;
  @ApiPropertyOptional() validDays?: number;
  @ApiPropertyOptional() codePrefix?: string;
}

export class CareSettingResponseDto {
  @ApiProperty() id: string;
  @ApiProperty({ description: 'Mã chiến dịch, ví dụ THANKS_AFTER_SERVICE' })
  key: string;
  @ApiProperty() enabled: boolean;
  @ApiProperty({ nullable: true, type: Number }) delayDays: number | null;
  @ApiProperty({ nullable: true, type: Number }) daysBefore: number | null;
  @ApiProperty() sendHourFrom: number;
  @ApiProperty() sendHourTo: number;
  @ApiProperty() skipSunday: boolean;
  @ApiProperty({ nullable: true, type: String }) templateId: string | null;
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'string' },
    description: 'Tham số template ZBS → nguồn dữ liệu',
  })
  templateParamMap: Record<string, string>;
  @ApiProperty({ nullable: true, type: Date }) activeFrom: Date | null;
  @ApiProperty() dedupeDays: number;
  @ApiProperty() maxPerPhone30d: number;
  @ApiProperty() lowRatingThreshold: number;
  @ApiProperty({ type: [String] }) lowRatingNotifyUserIds: string[];
  @ApiProperty({ nullable: true, type: () => CareVoucherConfigDto })
  voucherConfig: CareVoucherConfigDto | null;
  @ApiProperty({ nullable: true, type: String }) updatedBy: string | null;
  @ApiProperty() updatedAt: Date;
}

export class CareSettingListResponseDto {
  @ApiProperty({ type: () => [CareSettingResponseDto] })
  data: CareSettingResponseDto[];
}

export class CareSettingDataResponseDto {
  @ApiProperty({ type: () => CareSettingResponseDto })
  data: CareSettingResponseDto;
}

export class CareSettingUpdateExtraDto {
  @ApiProperty({ description: 'Số tin đang chờ bị hủy do tắt chiến dịch' })
  cancelledPending: number;
}

export class CareSettingUpdateResponseDto extends CareSettingDataResponseDto {
  @ApiProperty({ type: () => CareSettingUpdateExtraDto })
  extraData: CareSettingUpdateExtraDto;
}

export class CareOptOutResponseDto {
  @ApiProperty() id: string;
  @ApiProperty({ nullable: true, type: String }) phone: string | null;
  @ApiProperty() hasZaloUser: boolean;
  @ApiProperty({ nullable: true, type: String }) customerId: string | null;
  @ApiProperty({ enum: ['ZALO_WITHDRAW', 'ZALO_BLOCK', 'STAFF'] })
  source: string;
  @ApiProperty({ nullable: true, type: String }) reason: string | null;
  @ApiProperty({ nullable: true, type: String }) createdBy: string | null;
  @ApiProperty() createdAt: Date;
  @ApiProperty({ nullable: true, type: Date }) revokedAt: Date | null;
  @ApiProperty({ nullable: true, type: String }) revokedBy: string | null;
}

export class CareOptOutDataResponseDto {
  @ApiProperty({ type: () => CareOptOutResponseDto })
  data: CareOptOutResponseDto;
}

export class CareOptOutListResponseDto {
  @ApiProperty({ type: () => [CareOptOutResponseDto] })
  items: CareOptOutResponseDto[];
  @ApiProperty({ type: () => PaginationMetaDto })
  pagination: PaginationMetaDto;
}

/** Một đánh giá sau khi cập nhật xử lý (bản ghi đơn, không kèm dữ liệu join). */
export class CareFeedbackResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() messageId: string;
  @ApiProperty({ nullable: true, type: String }) caseId: string | null;
  @ApiProperty({ nullable: true, type: String }) customerId: string | null;
  @ApiProperty({ minimum: 1, maximum: 5 }) rating: number;
  @ApiProperty({ nullable: true, type: String }) comment: string | null;
  @ApiProperty() receivedAt: Date;
  @ApiProperty({ enum: ['NEW', 'CONTACTED', 'RESOLVED'] })
  handlingStatus: string;
  @ApiProperty({ nullable: true, type: String }) handledBy: string | null;
  @ApiProperty({ nullable: true, type: Date }) handledAt: Date | null;
  @ApiProperty({ nullable: true, type: String }) handlingNote: string | null;
}

export class CareFeedbackDataResponseDto {
  @ApiProperty({ type: () => CareFeedbackResponseDto })
  data: CareFeedbackResponseDto;
}

export class CareFeedbackListItemDto {
  @ApiProperty() id: string;
  @ApiProperty() messageId: string;
  @ApiProperty() rating: number;
  @ApiProperty({ nullable: true, type: String }) comment: string | null;
  @ApiProperty() receivedAt: Date;
  @ApiProperty({ enum: ['NEW', 'CONTACTED', 'RESOLVED'] })
  handlingStatus: string;
  @ApiProperty({ nullable: true, type: String }) handledBy: string | null;
  @ApiProperty({ nullable: true, type: Date }) handledAt: Date | null;
  @ApiProperty({ nullable: true, type: String }) handlingNote: string | null;
  @ApiProperty({ nullable: true, type: String }) phone: string | null;
  @ApiProperty({ nullable: true, type: String }) caseId: string | null;
  @ApiProperty({ nullable: true, type: String }) caseCode: string | null;
  @ApiProperty({ nullable: true, type: String }) licensePlate: string | null;
  @ApiProperty({ nullable: true, type: String }) customerName: string | null;
  @ApiProperty({ description: 'Đánh giá NEW quá hạn xử lý 24h' })
  overdue: boolean;
}

export class CareFeedbackListResponseDto {
  @ApiProperty({ type: () => [CareFeedbackListItemDto] })
  items: CareFeedbackListItemDto[];
  @ApiProperty({ type: () => PaginationMetaDto })
  pagination: PaginationMetaDto;
}

export class CareMessageListItemDto {
  @ApiProperty() id: string;
  @ApiProperty() campaign: string;
  @ApiProperty() status: string;
  @ApiProperty({ nullable: true, type: String }) skipReason: string | null;
  @ApiProperty({ nullable: true, type: String }) phone: string | null;
  @ApiProperty({ nullable: true, type: String }) caseId: string | null;
  @ApiProperty({ nullable: true, type: String }) caseCode: string | null;
  @ApiProperty({ nullable: true, type: String }) receptionId: string | null;
  @ApiProperty({ nullable: true, type: String }) receptionNo: string | null;
  @ApiProperty({ nullable: true, type: String }) licensePlate: string | null;
  @ApiProperty({ nullable: true, type: String }) customerId: string | null;
  @ApiProperty({ nullable: true, type: String }) customerName: string | null;
  @ApiProperty({ nullable: true, type: Date }) anchorAt: Date | null;
  @ApiProperty({ nullable: true, type: String }) anchorSource: string | null;
  @ApiProperty() scheduledAt: Date;
  @ApiProperty({ nullable: true, type: Date }) sentAt: Date | null;
  @ApiProperty({ nullable: true, type: Date }) deliveredAt: Date | null;
  @ApiProperty() attempts: number;
  @ApiProperty({ nullable: true, type: Number }) errorCode: number | null;
  @ApiProperty({ nullable: true, type: String }) errorMessage: string | null;
  @ApiProperty({ nullable: true, type: String }) templateId: string | null;
  @ApiProperty() createdAt: Date;
}

export class CareMessageListResponseDto {
  @ApiProperty({ type: () => [CareMessageListItemDto] })
  items: CareMessageListItemDto[];
  @ApiProperty({ type: () => PaginationMetaDto })
  pagination: PaginationMetaDto;
}

export class CareTestSendResultDto {
  @ApiProperty() messageId: string;
  @ApiProperty() status: string;
  @ApiProperty({ nullable: true, type: Number }) errorCode: number | null;
  @ApiProperty({ nullable: true, type: String }) errorMessage: string | null;
}

export class CareTestSendResponseDto {
  @ApiProperty({ type: () => CareTestSendResultDto })
  data: CareTestSendResultDto;
}

export class CareSendNowResultDto {
  @ApiProperty() id: string;
  @ApiProperty() status: string;
  @ApiProperty({ nullable: true, type: Number }) errorCode: number | null;
  @ApiProperty({ nullable: true, type: String }) errorMessage: string | null;
  @ApiProperty({ nullable: true, type: String }) skipReason: string | null;
}

export class CareSendNowResponseDto {
  @ApiProperty({ type: () => CareSendNowResultDto })
  data: CareSendNowResultDto;
}

export class CareReportMessageGroupDto {
  @ApiProperty() campaign: string;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'number' } })
  byStatus: Record<string, number>;
  @ApiProperty() total: number;
  @ApiProperty({ description: 'Chi phí ước tính (đồng)' })
  estimatedCost: number;
}

export class CareReportFeedbackDto {
  @ApiProperty() total: number;
  @ApiProperty({ nullable: true, type: Number }) averageRating: number | null;
  @ApiProperty() low: number;
  @ApiProperty() open: number;
  @ApiProperty() overdue: number;
}

export class CareMonthlyReportDto {
  @ApiProperty({ example: '2026-12' }) month: string;
  @ApiProperty({ type: () => [CareReportMessageGroupDto] })
  messages: CareReportMessageGroupDto[];
  @ApiProperty({ type: () => CareReportFeedbackDto })
  feedbacks: CareReportFeedbackDto;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'number' } })
  optOuts: Record<string, number>;
}

export class CareMonthlyReportResponseDto {
  @ApiProperty({ type: () => CareMonthlyReportDto })
  data: CareMonthlyReportDto;
}

export class ZaloConnectionDto {
  @ApiProperty({ enum: ['OK', 'TOKEN_INVALID', 'NOT_CONFIGURED'] })
  status: string;
  @ApiProperty({ enum: ['development', 'production'] }) sendMode: string;
  @ApiProperty({ nullable: true, type: Date }) expiresAt: Date | null;
  @ApiProperty({ nullable: true, type: Date }) lastRefreshAt: Date | null;
  @ApiProperty({ nullable: true, type: String }) lastError: string | null;
  @ApiProperty({ nullable: true, type: Date }) invalidSince: Date | null;
}

export class ZaloConnectionResponseDto {
  @ApiProperty({ type: () => ZaloConnectionDto })
  data: ZaloConnectionDto;
}

export class CareNotifyRecipientDto {
  @ApiProperty() id: string;
  @ApiProperty() email: string;
  @ApiProperty({ nullable: true, type: String }) fullName: string | null;
}

export class CareNotifyRecipientListResponseDto {
  @ApiProperty({ type: () => [CareNotifyRecipientDto] })
  data: CareNotifyRecipientDto[];
}
