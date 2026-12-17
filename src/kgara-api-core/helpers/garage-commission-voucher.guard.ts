/**
 * Phiếu chi hoa hồng theo đơn (6.1, 6.2, 6.3) chỉ gắn được vào phiếu dịch vụ có khoản hoa hồng đó
 * trên KGara. Dùng chung cho API v1 và v2. Không xét tình trạng phiếu: được chi trước khi hoàn thành.
 */
import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { KgaraCase } from '../entities/kgara_case.entity';
import {
  getKgaraCommissionKind,
  readKgaraCommissionAmounts,
} from '../utils/kgara-commission.util';
import type { GarageVoucherRuleState } from './garage-cashflow-voucher-rules';

export async function assertGarageCommissionCase(
  manager: EntityManager,
  next: GarageVoucherRuleState,
  previous?: GarageVoucherRuleState,
): Promise<void> {
  const content = next.paymentContent?.trim();
  const kind = getKgaraCommissionKind(content);
  if (!kind || !next.caseId || next.voucherType !== 'PAYMENT') return;
  if (next.paymentStatus === 'CANCELLED') return;
  if (
    previous &&
    previous.caseId === next.caseId &&
    previous.paymentContent?.trim() === content
  ) {
    return;
  }

  const kase = await manager.findOne(KgaraCase, {
    where: { id: next.caseId },
    select: { id: true, soChungTu: true, rawData: true },
  });
  if (!(readKgaraCommissionAmounts(kase)[kind] > 0)) {
    throw new BadRequestException(
      `Phiếu dịch vụ ${kase?.soChungTu ?? ''} không có khoản "${content}" trên KGara. Hãy chọn đúng phiếu dịch vụ hoặc nội dung chi.`,
    );
  }
}
