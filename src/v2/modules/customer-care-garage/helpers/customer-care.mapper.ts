import type {
  CareFeedbackResponseDto,
  CareOptOutResponseDto,
  CareSettingResponseDto,
} from '../dto/customer-care-response.dto';
import type { CustomerCareFeedbackGarage } from '../entities/customer-care-feedback-garage.entity';
import type { CustomerCareOptOutGarage } from '../entities/customer-care-opt-out-garage.entity';
import type { CustomerCareSettingGarage } from '../entities/customer-care-setting-garage.entity';

export function toCareSettingResponse(
  row: CustomerCareSettingGarage,
): CareSettingResponseDto {
  return {
    id: row.id,
    key: row.key,
    enabled: row.enabled,
    delayDays: row.delayDays,
    daysBefore: row.daysBefore,
    sendHourFrom: row.sendHourFrom,
    sendHourTo: row.sendHourTo,
    skipSunday: row.skipSunday,
    templateId: row.templateId,
    templateParamMap: row.templateParamMap ?? {},
    activeFrom: row.activeFrom,
    dedupeDays: row.dedupeDays,
    maxPerPhone30d: row.maxPerPhone30d,
    lowRatingThreshold: row.lowRatingThreshold,
    lowRatingNotifyUserIds: row.lowRatingNotifyUserIds ?? [],
    voucherConfig: row.voucherConfig,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt,
  };
}

export function toCareFeedbackResponse(
  row: CustomerCareFeedbackGarage,
): CareFeedbackResponseDto {
  return {
    id: row.id,
    messageId: row.messageId,
    caseId: row.caseId,
    customerId: row.customerId,
    rating: row.rating,
    comment: row.comment,
    receivedAt: row.receivedAt,
    handlingStatus: row.handlingStatus,
    handledBy: row.handledBy,
    handledAt: row.handledAt,
    handlingNote: row.handlingNote,
  };
}

export function toCareOptOutResponse(
  row: CustomerCareOptOutGarage,
): CareOptOutResponseDto {
  return {
    id: row.id,
    phone: row.phone,
    hasZaloUser: Boolean(row.zaloUserId),
    customerId: row.customerId,
    source: row.source,
    reason: row.reason,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    revokedAt: row.revokedAt,
    revokedBy: row.revokedBy,
  };
}
