import { BadRequestException } from '@nestjs/common';

import type { ExportReconciliationGarageDto } from '../dto/reconciliation-garage.dto';
import type { ReconciliationGarageScope } from '../services/reconciliation-garage-data.service';

/** Phạm vi đối soát: theo danh sách phiếu, không có thì theo kỳ. Dùng chung cho file Excel và trang web. */
export function toReconciliationGarageScope(
  dto: ExportReconciliationGarageDto,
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
