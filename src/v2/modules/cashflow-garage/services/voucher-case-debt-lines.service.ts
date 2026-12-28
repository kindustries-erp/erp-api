import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { branchWhere } from '@/v2/core/platform/branches';
import { toMoney } from '@/v2/core/flows/debts';
import { CaseGarage } from '../../cases-garage/entities/case-garage.entity';
import type { VoucherCaseDebtLineRow } from '../dto/cashflow-voucher-garage.types';
import { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import { DebtGarage } from '../entities/debt-garage.entity';
import { voucherAllocatedByDebt } from '../helpers/garage-debt-balances.reader';
import { VOUCHER_DEBT_PARTY_TYPES } from '../helpers/voucher-debt-lines.rules';

const orderOf = (d: DebtGarage): number =>
  (VOUCHER_DEBT_PARTY_TYPES as readonly string[]).indexOf(d.partyType);

/**
 * Các khoản phải thu, phải trả của một phiếu dịch vụ để người dùng chọn khi lập phiếu thu chi (chỉ đọc).
 * Đang sửa phiếu thì cộng lại phần chính phiếu đó đã trừ, để số còn nợ là số trước khi có phiếu.
 */
@Injectable()
export class VoucherCaseDebtLinesService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async find(
    branchId: string | undefined,
    caseId: string,
    voucherId?: string,
  ): Promise<VoucherCaseDebtLineRow[]> {
    const manager = this.dataSource.manager;
    const scope = { ...branchWhere(branchId), isDeleted: false };
    const kase = await manager
      .getRepository(CaseGarage)
      .findOne({ where: { id: caseId, ...scope } });
    if (!kase) throw new NotFoundException('Không có vụ việc trong chi nhánh');
    if (
      voucherId &&
      !(await manager
        .getRepository(CashflowVoucherGarage)
        .findOne({ where: { id: voucherId, ...scope } }))
    )
      throw new NotFoundException('Không có phiếu thu chi');

    const debts = await manager.getRepository(DebtGarage).find({
      where: { caseId, isDeleted: false },
      order: { id: 'ASC' },
    });
    const own = voucherId
      ? await voucherAllocatedByDebt(manager, voucherId)
      : new Map<string, number>();
    return debts
      .filter((d) => d.status !== 'VOID' && orderOf(d) >= 0)
      .sort(
        (a, b) =>
          orderOf(a) - orderOf(b) ||
          (a.partyKey ?? '').localeCompare(b.partyKey ?? ''),
      )
      .map((d) => {
        const used = own.get(d.id) ?? 0;
        return {
          debtId: d.id,
          direction: d.direction,
          partyType: d.partyType,
          partyKey: d.partyKey ?? '',
          partyCode: d.partyCode,
          partyName: d.partyName ?? null,
          originalAmount: toMoney(d.originalAmount),
          settledAmount: toMoney(toMoney(d.settledAmount) - used),
          balance: toMoney(toMoney(d.balanceAmount) + used),
          voucherAmount: used,
        };
      });
  }
}
