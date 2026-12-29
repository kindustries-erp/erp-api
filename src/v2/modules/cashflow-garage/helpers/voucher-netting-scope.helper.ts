import { BadRequestException } from '@nestjs/common';

import {
  type FlowIssue,
  FlowRejectedException,
  issue,
} from '@/v2/core/flows/base';

import type { UpdateCashflowVoucherGarageDto } from '../dto/create-cashflow-voucher-garage.dto';
import type { StatementNettingScope } from '../ports/statement-netting.port';

/** Phiếu dịch vụ và dòng sao kê mà nội dung lưu nhắc tới. */
export const voucherScope = (
  dto: UpdateCashflowVoucherGarageDto,
): StatementNettingScope => ({
  caseIds: [dto.caseId, ...(dto.caseSplits ?? []).map((s) => s.caseId)],
  lineIds: [dto.managementVoucherId],
});

/** Luật phiếu bị vi phạm thì thành issue; lỗi khác, hoặc lỗi đã kèm issue của bước cấn trừ, ném tiếp. */
export function voucherRuleIssue(
  error: unknown,
  code = 'VOUCHER_RULE',
): FlowIssue {
  if (
    !(error instanceof BadRequestException) ||
    error instanceof FlowRejectedException
  ) {
    throw error;
  }
  return issue(code, error.message);
}
