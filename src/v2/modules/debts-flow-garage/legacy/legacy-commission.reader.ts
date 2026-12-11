import type { EntityManager } from 'typeorm';
import { KgaraCase } from '@/kgara-api-core/entities/kgara_case.entity';
import { KgaraCashflowVoucher } from '@/kgara-api-core/entities/kgara_cashflow_voucher.entity';
import { CaseGarage } from '../../cases-garage/entities/case-garage.entity';
import { getCaseCommissions } from '../../cases-garage/rules/case-commission.rules';
import { CommissionSettlementGarage } from '../entities/commission-settlement-garage.entity';

const NO_DUES = { broker: 0, assessor: 0 };

/**
 * Nguồn tính phân bổ hoa hồng của một vụ việc. Phiếu đọc ở bảng V1 vì phiếu V2 cũng được ghi sang đó.
 * Chỉ phiếu hoàn thành và chưa sửa đè chi phí có hoa hồng, cùng điều kiện với số "đã chi" V2.
 */
export async function loadCommissionSources(
  manager: EntityManager,
  caseId: string,
) {
  const stored = await manager
    .getRepository(CaseGarage)
    .findOne({ where: { id: caseId } });
  const kase =
    stored && !stored.overrides?.cost
      ? await manager
          .getRepository(KgaraCase)
          .findOne({ where: { id: caseId } })
      : null;
  const dues = kase
    ? getCaseCommissions(stored!.status, kase.rawData)
    : NO_DUES;
  if (dues.broker <= 0 && dues.assessor <= 0) {
    return { dues: NO_DUES, vouchers: [], settlements: [] };
  }
  return {
    dues,
    vouchers: await manager.getRepository(KgaraCashflowVoucher).find({
      where: { caseId, voucherType: 'PAYMENT', paymentStatus: 'PAID' },
    }),
    settlements: await manager
      .getRepository(CommissionSettlementGarage)
      .find({ where: { caseId, isDeleted: false } }),
  };
}
