import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { invoiceSearchTerms } from '@/v2/core/data/invoices/helpers/invoice-search.sql';
import type { CaseGarage } from '@/v2/modules/cases-garage/entities/case-garage.entity';
import { isOjClassification } from '@/v2/modules/cases-garage/rules/case-oj-debt.rules';
import { CaseCommandService } from '@/v2/modules/cases-garage/services/case-command.service';
import {
  invoiceNetoffBlockedReason,
  type NetoffInvoiceRow,
} from '@/v2/modules/netoff-flow-finance/adapters/invoice-netoff-target.adapter';

import type { QueryDebtInvoiceCandidatesDto } from '../dto/debt-invoices-request.dto';
import type {
  CaseDebtInvoicesDto,
  DebtInvoiceCandidateDto,
  DebtInvoiceCandidatesDto,
  DebtInvoiceLineDto,
} from '../dto/debt-invoices-response.types';
import {
  CASE_DEBTS_SQL,
  type CaseDebtRow,
  DEBT_ALLOCATIONS_SQL,
  DEBT_CASES_SQL,
  DEBT_INVOICE_CANDIDATES_SQL,
  LINKED_INVOICES_SQL,
  STATEMENT_INVOICES_SQL,
} from '../helpers/debt-invoices.sql';
import {
  crossStatements,
  debtInvoiceStatus,
  type LinkedInvoiceForMatch,
  type StatementInvoiceRow,
  suggestDebtInvoices,
} from '../rules/debt-invoices.rules';
import type { DebtInvoicesCaller } from './debt-invoices-command.service';

type AllocationRow = NetoffInvoiceRow & {
  allocationId: string;
  debtId: string;
  amount: number;
  issueDate: string | null;
  partnerName: string | null;
};

const PAGE_SIZE = 20;
const sum = (rows: { amount: number }[]) =>
  Math.round(rows.reduce((total, r) => total + r.amount * 100, 0)) / 100;

/** Phiếu có xuất hóa đơn: báo giá có thuế, hoặc người dùng chọn khách muốn xuất. */
export function caseIssuesInvoice(
  row: Pick<CaseGarage, 'quoteDetail'>,
): boolean {
  return !!(row.quoteDetail?.hasVatInvoice || row.quoteDetail?.wantsInvoice);
}

/** Đọc tình trạng hóa đơn của từng khoản nợ trong phiếu và danh sách hóa đơn chọn được. */
@Injectable()
export class DebtInvoicesQueryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly cases: CaseCommandService,
  ) {}

  async forCase(
    caller: DebtInvoicesCaller,
    caseId: string,
  ): Promise<CaseDebtInvoicesDto> {
    const { manager } = this.dataSource;
    const owner = await this.cases.findOwned(manager, caller.branchId, caseId);
    const debts: CaseDebtRow[] = await manager.query(CASE_DEBTS_SQL, [caseId]);
    const ids = debts.map((d) => d.id);
    const [allocations, statements, linked] = (await Promise.all([
      manager.query(DEBT_ALLOCATIONS_SQL, [ids]),
      manager.query(STATEMENT_INVOICES_SQL, [ids]),
      manager.query(LINKED_INVOICES_SQL, [caseId]),
    ])) as [AllocationRow[], StatementInvoiceRow[], LinkedInvoiceForMatch[]];

    const pairs = allocations.map((a) => ({
      debtId: a.debtId,
      invoiceId: a.id,
    }));
    const lines = debts
      .map((debt): DebtInvoiceLineDto => {
        const own = allocations.filter((a) => a.debtId === debt.id);
        const invoicedAmount = sum(own);
        const reasons = own.map((a) => invoiceNetoffBlockedReason(a));
        return {
          debtId: debt.id,
          direction: debt.direction,
          partyType: debt.partyType,
          partyName: debt.partyName || null,
          originalAmount: debt.originalAmount,
          settledAmount: debt.settledAmount,
          invoicedAmount,
          ...debtInvoiceStatus({
            debt,
            invoicedAmount,
            hasInactiveInvoice: reasons.some(Boolean),
            issuesInvoice: caseIssuesInvoice(owner),
          }),
          allocations: own.map((a, index) => ({
            id: a.allocationId,
            invoiceId: a.id,
            code: a.code || a.id,
            issueDate: a.issueDate,
            partnerName: a.partnerName,
            totalAmount: Number(a.total_amount),
            amount: a.amount,
            blockedReason: reasons[index],
          })),
          crossStatements: crossStatements(debt.id, statements, pairs),
        };
      })
      .filter((line, index) => isVisible(line, debts[index]));
    return {
      caseId,
      lines,
      suggestions: suggestDebtInvoices(linked, lines),
      needsOutInvoice:
        isOjClassification(owner.classification) && !!owner.excludeFromDebt,
    };
  }

  async candidates(
    caller: DebtInvoicesCaller,
    debtId: string,
    query: QueryDebtInvoiceCandidatesDto,
  ): Promise<DebtInvoiceCandidatesDto> {
    const { manager } = this.dataSource;
    const [found]: { caseId: string | null }[] = await manager.query(
      DEBT_CASES_SQL,
      [[debtId]],
    );
    if (!found?.caseId) {
      throw new NotFoundException('Không tìm thấy khoản nợ của phiếu dịch vụ');
    }
    const { lines } = await this.forCase(caller, found.caseId);
    const line = lines.find((l) => l.debtId === debtId);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? PAGE_SIZE;
    // Khoản hết hiệu lực, vật tư kho và hoa hồng không cấn được nên không có hóa đơn nào để chọn.
    if (!line?.canAllocate) return toPage([], 0, page, pageSize);

    const terms = invoiceSearchTerms(query.search);
    const rows: (DebtInvoiceCandidateDto & { total: number })[] =
      await manager.query(DEBT_INVOICE_CANDIDATES_SQL, [
        line.direction === 'RECEIVABLE' ? 'OUT' : 'IN',
        found.caseId,
        line.missingAmount,
        line.partyName ?? '',
        terms.text,
        terms.amount,
        caller.strictBranchId ?? null,
        pageSize,
        (page - 1) * pageSize,
      ]);
    return toPage(
      rows.map(({ total: _total, ...item }) => item),
      rows[0]?.total ?? 0,
      page,
      pageSize,
    );
  }
}

/** Ẩn khoản bằng 0 và khoản hết hiệu lực, trừ khi còn hóa đơn đang cấn để người dùng thấy mà gỡ. */
function isVisible(line: DebtInvoiceLineDto, debt: CaseDebtRow): boolean {
  if (line.allocations.length) return true;
  return debt.active && (debt.originalAmount > 0 || debt.settledAmount > 0);
}

function toPage(
  items: DebtInvoiceCandidateDto[],
  total: number,
  page: number,
  pageSize: number,
): DebtInvoiceCandidatesDto {
  return {
    items,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
}
