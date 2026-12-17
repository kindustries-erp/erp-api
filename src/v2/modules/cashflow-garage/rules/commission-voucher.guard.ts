/**
 * Phiếu chi hoa hồng theo đơn (6.1, 6.2, 6.3) chỉ gắn được vào phiếu dịch vụ có khoản hoa hồng đó
 * trên KGara. Bản V2. Không xét tình trạng phiếu: được chi trước khi hoàn thành.
 */
import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { KgaraCase } from '@/kgara-api-core/entities/kgara_case.entity';
import { readCaseCommissions } from '../../cases-garage/rules/case-commission.rules';
import {
  PAYMENT_CONTENT_ASSESSOR_COMMISSION,
  PAYMENT_CONTENT_BROKER_COMMISSION,
  PAYMENT_CONTENT_GENERAL_COMMISSION,
} from './cashflow-payment.rules';
import type { GarageVoucherRuleState } from './cashflow-voucher.rules';

const COMMISSION_BY_CONTENT = {
  [PAYMENT_CONTENT_BROKER_COMMISSION]: 'broker',
  [PAYMENT_CONTENT_ASSESSOR_COMMISSION]: 'assessor',
  [PAYMENT_CONTENT_GENERAL_COMMISSION]: 'general',
} as const;

export async function assertGarageCommissionCase(
  manager: EntityManager,
  next: GarageVoucherRuleState,
  previous?: GarageVoucherRuleState,
): Promise<void> {
  const content = next.paymentContent?.trim();
  const kind =
    COMMISSION_BY_CONTENT[content as keyof typeof COMMISSION_BY_CONTENT];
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
  if (
    !(readCaseCommissions(kase?.rawData as Record<string, unknown>)[kind] > 0)
  ) {
    throw new BadRequestException(
      `Phiếu dịch vụ ${kase?.soChungTu ?? ''} không có khoản "${content}" trên KGara. Hãy chọn đúng phiếu dịch vụ hoặc nội dung chi.`,
    );
  }
}
