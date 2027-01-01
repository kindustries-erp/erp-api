import { BadRequestException } from '@nestjs/common';

import type { OpenReconciliationGarageDto } from '../dto/reconciliation-garage.dto';
import type { ReconciliationGarageScope } from '../services/reconciliation-garage-data.service';

/** Phạm vi đối soát: theo danh sách phiếu, không có thì theo kỳ. */
export function toReconciliationGarageScope(
  dto: OpenReconciliationGarageDto,
): ReconciliationGarageScope {
  if (dto.caseIds?.length) {
    return { dateFrom: null, dateTo: null, caseIds: [...new Set(dto.caseIds)] };
  }
  if (!dto.dateFrom || !dto.dateTo) {
    throw new BadRequestException(
      'Chọn khoảng ngày hoặc phiếu dịch vụ cần đối chiếu',
    );
  }
  if (dto.dateFrom > dto.dateTo) {
    throw new BadRequestException('Từ ngày phải trước đến ngày');
  }
  return { dateFrom: dto.dateFrom, dateTo: dto.dateTo, caseIds: null };
}
