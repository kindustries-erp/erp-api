import { Injectable, NotFoundException } from '@nestjs/common';
import { type EntityManager, In } from 'typeorm';

import { CashflowVoucherGarage } from '@/v2/modules/cashflow-garage/entities/cashflow-voucher-garage.entity';
import { lockGarageVoucherSeries } from '@/v2/modules/cashflow-garage/helpers/garage-voucher-code.helper';
import { lockVouchersAndCases } from '@/v2/modules/cashflow-garage/helpers/voucher-lock.helper';
import type { StatementNettingScope } from '@/v2/modules/cashflow-garage/ports/statement-netting.port';
import { GarageVoucherCaseSplitService } from '@/v2/modules/cashflow-garage/services/garage-voucher-case-split.service';
import { CaseCommandService } from '@/v2/modules/cases-garage/services/case-command.service';

import { DEBT_CASE_IDS_SQL } from '../helpers/case-settlement.sql';
import {
  readSettlementDebt,
  type SettlementDebt,
} from '../helpers/settlement-state.reader';

/** Bước đầu của mọi lệnh: khóa theo thứ tự chung ở `lockCases`, rồi mới đọc số còn nợ. */
@Injectable()
export class SettlementLockService {
  constructor(
    private readonly cases: CaseCommandService,
    private readonly splits: GarageVoucherCaseSplitService,
  ) {}

  /**
   * Khóa dãy số, phiếu thu chi, rồi mọi phiếu dịch vụ của lệnh. Trả id các phiếu dịch vụ. Chứng từ không có thì
   * bỏ qua: thân lệnh tự báo lỗi.
   */
  async lockScope(
    manager: EntityManager,
    {
      series = [],
      voucherIds = [],
      caseIds = [],
      debtIds = [],
    }: StatementNettingScope,
  ): Promise<string[]> {
    const all = new Set(caseIds.filter((id): id is string => !!id));
    if (series.length) await lockGarageVoucherSeries(manager, series);
    const vouchers = voucherIds.filter((id): id is string => !!id);
    if (vouchers.length) {
      await lockVouchersAndCases(manager, vouchers, []);
      const rows = await manager
        .getRepository(CashflowVoucherGarage)
        .find({ where: { id: In(vouchers), isDeleted: false } });
      for (const row of rows) {
        (await this.splits.caseIdsOf(manager, row)).forEach((id) =>
          all.add(id),
        );
      }
    }
    const debts = debtIds.filter((id): id is string => !!id);
    if (debts.length) {
      const rows = await manager.query<{ caseId: string }[]>(
        DEBT_CASE_IDS_SQL,
        [debts],
      );
      rows.forEach((r) => all.add(r.caseId));
    }
    const ids = [...all].sort();
    await lockVouchersAndCases(manager, [], ids);
    return ids;
  }

  async lockDebt(
    manager: EntityManager,
    branchId: string | undefined,
    debtId: string,
    voucherId?: string,
  ): Promise<SettlementDebt> {
    const found = await readSettlementDebt(manager, debtId);
    if (!found) {
      throw new NotFoundException('Không tìm thấy khoản nợ của phiếu dịch vụ');
    }
    let caseIds: (string | null | undefined)[] = [];
    if (voucherId) {
      await lockVouchersAndCases(manager, [voucherId], []);
      const voucher = await manager
        .getRepository(CashflowVoucherGarage)
        .findOne({ where: { id: voucherId, isDeleted: false } });
      if (!voucher) throw new NotFoundException('Không có phiếu thu chi');
      caseIds = await this.splits.caseIdsOf(manager, voucher);
    }
    await lockVouchersAndCases(manager, [], [...caseIds, found.caseId]);
    await this.cases.findOwned(manager, branchId, found.caseId);
    return (await readSettlementDebt(manager, debtId)) ?? found;
  }
}
