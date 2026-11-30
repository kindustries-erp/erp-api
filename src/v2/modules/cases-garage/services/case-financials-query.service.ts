import { Injectable } from '@nestjs/common';
import { buildPagination } from '@/common/utils/paginated-result';
import type {
  CaseFinancialSummary,
  CaseGrossProfit,
  CaseSettlementListResponse,
} from '../dto/case-financials.types';
import { LegacyCaseReader } from '../legacy-source/legacy-case.reader';
import {
  commissionOutsidePayable,
  splitLedgerCommission,
} from '../rules/case-commission.rules';
import {
  resolveCostBreakdown,
  summarizeJournal,
} from '../rules/case-money.rules';
import { resolvePayerSplit } from '../rules/case-settlement.rules';
import { CaseDetailQueryService } from './case-detail-query.service';

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Tài chính của một vụ việc (chỉ đọc). Lấy vụ việc qua `CaseDetailQueryService` để kiểm chi nhánh,
 * xóa mềm và để số tổng đúng bằng màn chi tiết; chỉ đọc thêm các dòng cấn trừ.
 */
@Injectable()
export class CaseFinancialsQueryService {
  constructor(
    private readonly detail: CaseDetailQueryService,
    private readonly legacy: LegacyCaseReader,
  ) {}

  async summary(
    branchId: string | undefined,
    id: string,
  ): Promise<CaseFinancialSummary> {
    const item = await this.detail.findById(branchId, id);
    const settlements = await this.legacy.settlementDetails(item.id);
    const paid = item.paidAmount ?? 0;
    return {
      caseId: item.id,
      caseCode: item.caseCode,
      status: item.status,
      receivable: {
        total: item.totalAmountWithTax ?? 0,
        paid,
        outstanding: item.outstandingAmount,
        overCollected: item.overCollectedAmount,
        unassignedCommission: item.unassignedCommissionAmount,
        ...resolvePayerSplit({
          status: item.status,
          totalWithTax: item.totalAmountWithTax,
          customerDue: item.customerReceivableAmount,
          insurerDue: item.insurerReceivableAmount,
          settlements,
        }),
      },
      payable: {
        cost: item.cost,
        amount: item.payableAmount,
        paidOut: item.paidOutAmount,
        commissionPaid: item.commissionPaidAmount,
        supplierExcess: item.supplierExcessAmount,
        remaining: item.remainingPayable,
        overPaid: item.overPaidAmount,
      },
      result: {
        revenue: item.revenue,
        cost: item.cost,
        profit: item.profit,
        margin: item.margin,
      },
      cashBalance: round2(
        paid - item.paidOutAmount - item.supplierExcessAmount,
      ),
      dataWarnings: item.dataWarnings,
    };
  }

  async grossProfit(
    branchId: string | undefined,
    id: string,
  ): Promise<CaseGrossProfit> {
    const item = await this.detail.findById(branchId, id);
    const journal =
      item.cost === null ? null : await this.legacy.journalItems(item.id);
    const costBreakdown = resolveCostBreakdown(
      item.cost,
      journal,
      commissionOutsidePayable(item),
    );
    return {
      caseId: item.id,
      caseCode: item.caseCode,
      status: item.status,
      revenue: item.revenue,
      cost: item.cost,
      profit: item.profit,
      margin: item.margin,
      discount: summarizeJournal(journal)?.discount ?? null,
      costBreakdown,
      commissionSplit:
        costBreakdown &&
        splitLedgerCommission(
          item.quoteDetail && {
            assessor: item.quoteDetail.insurerCommissionAmount,
            broker: item.quoteDetail.brokerCommissionAmount,
          },
          costBreakdown.commission,
        ),
      dataWarnings: item.dataWarnings,
    };
  }

  /** Trả mọi dòng trong một trang: số dòng cấn trừ của một vụ việc nhỏ. */
  async settlements(
    branchId: string | undefined,
    id: string,
  ): Promise<CaseSettlementListResponse> {
    const item = await this.detail.findById(branchId, id);
    const items = await this.legacy.settlementDetails(item.id);
    return {
      items,
      pagination: buildPagination(1, Math.max(items.length, 1), items.length),
    };
  }
}
