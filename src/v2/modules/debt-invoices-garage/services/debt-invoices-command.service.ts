import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

import {
  type FlowCommandMeta,
  type FlowOutcome,
  type FlowResult,
} from '@/v2/core/flows/base';
import {
  AbstractNetoffFlowService,
  type NetoffContext,
  type NetoffResultData,
} from '@/v2/core/flows/netoff';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import { CaseCommandService } from '@/v2/modules/cases-garage/services/case-command.service';
import {
  CaseLinkedInvoiceCommandService,
  type CaseLinkResult,
} from '@/v2/modules/cases-garage/services/case-linked-invoice-command.service';
import { StatementNettingGate } from '@/v2/modules/cashflow-garage/services/statement-netting.gate';
import { NetoffLedgerAdapter } from '@/v2/modules/netoff-flow-finance/adapters/netoff-ledger.adapter';

import { GarageDebtTargetAdapter } from '../adapters/garage-debt-target.adapter';
import { InvoiceSourceAdapter } from '../adapters/invoice-source.adapter';
import {
  DEBT_CASES_SQL,
  GARAGE_DEBT_TARGET_TYPE,
  INVOICE_SOURCE_TYPE,
  INVOICES_OUT_OF_BRANCH_SQL,
} from '../helpers/debt-invoices.sql';

export interface DebtInvoicesCaller {
  /** Chi nhánh đang chọn; trống là mọi chi nhánh. */
  branchId: string | undefined;
  /** Chi nhánh bắt buộc khi quyền bị giới hạn: hóa đơn cũng phải thuộc chi nhánh này. */
  strictBranchId: string | undefined;
}

export interface DebtInvoiceLineInput {
  invoiceId: string;
  debtId: string;
  amount: number;
}

/** Kết quả gắn hóa đơn theo từng phiếu dịch vụ, để chạy việc sau commit. */
export type DebtInvoiceLinks = Map<string, CaseLinkResult>;

interface DebtCaseRow {
  debtId: string;
  caseId: string | null;
  direction: 'RECEIVABLE' | 'PAYABLE';
}

/**
 * Cấn hóa đơn vào từng khoản nợ garage, ghi sổ `finance_netoff_allocations` (`INVOICE → GARAGE_DEBT`).
 * Không ghi `debts_garage`, `debt_allocations_garage` hay bút toán: nợ chỉ giảm khi có tiền.
 * Thứ tự khóa: phiếu dịch vụ → hóa đơn → khoản nợ. Khóa phiếu trước để không ai gỡ hóa đơn khỏi phiếu cùng lúc.
 */
@Injectable()
export class DebtInvoicesCommandService extends AbstractNetoffFlowService {
  protected readonly targets: GarageDebtTargetAdapter[];

  constructor(
    protected readonly dataSource: DataSource,
    protected readonly idempotency: FlowIdempotencyStore,
    /** Chỉ phần sao kê cấn hóa đơn có việc sau commit; cấn hóa đơn vào khoản nợ thì không. */
    protected readonly events: StatementNettingGate,
    protected readonly source: InvoiceSourceAdapter,
    debts: GarageDebtTargetAdapter,
    protected readonly ledger: NetoffLedgerAdapter,
    private readonly cases: CaseCommandService,
    private readonly links: CaseLinkedInvoiceCommandService,
  ) {
    super();
    this.targets = [debts];
  }

  /** Cấn và gắn hóa đơn vào phiếu nếu chưa gắn, trong cùng transaction. */
  async allocate(
    caller: DebtInvoicesCaller,
    lines: DebtInvoiceLineInput[],
    meta: FlowCommandMeta,
  ): Promise<FlowResult<NetoffResultData>> {
    let linked: DebtInvoiceLinks = new Map();
    const result = await this.run(
      { operation: 'debt-invoices.allocate', meta, payload: { lines } },
      async (context) => {
        const scope = {
          debtIds: lines.map((l) => l.debtId),
          plannedInvoices: lines,
          strictBranchId: caller.strictBranchId,
        };
        const step = await this.events.around(context, meta, scope, () =>
          this.allocateWithin(context, caller, lines, meta),
        );
        linked = step.linked;
        return step.outcome;
      },
    );
    await this.afterLinked(linked);
    return result;
  }

  /**
   * Thân của `allocate` trong transaction của lệnh lớn hơn. Người gọi giữ `linked` và gọi `afterLinked` sau
   * commit. Chạy thử không gắn hóa đơn: có thể còn lỗi trong `issues`, và phiếu sẽ được rollback.
   */
  async allocateWithin(
    context: NetoffContext,
    caller: DebtInvoicesCaller,
    lines: DebtInvoiceLineInput[],
    meta: Omit<FlowCommandMeta, 'dryRun'>,
  ): Promise<{
    outcome: FlowOutcome<NetoffResultData>;
    linked: DebtInvoiceLinks;
  }> {
    const { manager } = context;
    const linked: DebtInvoiceLinks = new Map();
    const debts = await this.lockCases(
      manager,
      caller,
      lines.map((l) => l.debtId),
    );
    await assertInvoiceBranch(manager, caller, lines);
    const outcome = await this.applyWithin(
      context,
      {
        lines: lines.map((l) => ({
          sourceId: l.invoiceId,
          targetType: GARAGE_DEBT_TARGET_TYPE,
          targetId: l.debtId,
          amount: l.amount,
        })),
        reversalIds: [],
      },
      meta,
    );
    if (context.dryRun) return { outcome, linked };
    for (const [caseId, items] of linkItems(lines, debts)) {
      linked.set(
        caseId,
        await this.links.linkInTransaction(
          manager,
          caller.branchId,
          caseId,
          items,
        ),
      );
    }
    return { outcome, linked };
  }

  /** Sau commit: phiếu vừa có thêm hóa đơn thì dựng lại sổ nợ và bút toán như khi gắn tay. */
  async afterLinked(linked: DebtInvoiceLinks): Promise<void> {
    for (const [caseId, link] of linked) {
      if (link.created.length) await this.links.afterCommit(caseId, link);
    }
  }

  /** Gỡ các lần cấn. Hóa đơn vẫn gắn với phiếu. */
  release(
    caller: DebtInvoicesCaller,
    allocationIds: string[],
    meta: FlowCommandMeta,
  ): Promise<FlowResult<NetoffResultData>> {
    const ids = [...new Set(allocationIds)];
    return this.run(
      { operation: 'debt-invoices.reverse', meta, payload: { ids } },
      async (context) => {
        const rows = await this.ledger.findByIds(context.manager, ids);
        const scope = {
          debtIds: rows
            .filter((r) => r.targetType === GARAGE_DEBT_TARGET_TYPE)
            .map((r) => r.targetId),
          strictBranchId: caller.strictBranchId,
        };
        return this.events.around(context, meta, scope, () =>
          this.releaseWithin(context, caller, ids, meta),
        );
      },
    );
  }

  /** Thân của `release` trong transaction của lệnh lớn hơn. */
  async releaseWithin(
    context: NetoffContext,
    caller: DebtInvoicesCaller,
    allocationIds: string[],
    meta: Omit<FlowCommandMeta, 'dryRun'>,
  ): Promise<FlowOutcome<NetoffResultData>> {
    const ids = [...new Set(allocationIds)];
    const { manager } = context;
    const rows = await this.ledger.findByIds(manager, ids);
    const own = rows.filter(
      (r) =>
        r.sourceType === INVOICE_SOURCE_TYPE &&
        r.targetType === GARAGE_DEBT_TARGET_TYPE,
    );
    if (own.length !== ids.length) {
      throw new NotFoundException('Không tìm thấy lần cấn hóa đơn cần gỡ');
    }
    await this.lockCases(
      manager,
      caller,
      own.map((r) => r.targetId),
    );
    return this.applyWithin(context, { lines: [], reversalIds: ids }, meta);
  }

  /** Khoản nợ phải thuộc phiếu mà người gọi thấy được; khóa các phiếu theo thứ tự id. */
  private async lockCases(
    manager: EntityManager,
    caller: DebtInvoicesCaller,
    debtIds: string[],
  ): Promise<Map<string, DebtCaseRow>> {
    const ids = [...new Set(debtIds)];
    const rows: DebtCaseRow[] = await manager.query(DEBT_CASES_SQL, [ids]);
    if (rows.length !== ids.length || rows.some((r) => !r.caseId)) {
      throw new NotFoundException('Không tìm thấy khoản nợ của phiếu dịch vụ');
    }
    for (const caseId of [...new Set(rows.map((r) => r.caseId!))].sort()) {
      await this.cases.findOwned(manager, caller.branchId, caseId, true);
    }
    return new Map(rows.map((r) => [r.debtId, r]));
  }
}

async function assertInvoiceBranch(
  manager: EntityManager,
  caller: DebtInvoicesCaller,
  lines: DebtInvoiceLineInput[],
): Promise<void> {
  if (!caller.strictBranchId) return;
  const outside: unknown[] = await manager.query(INVOICES_OUT_OF_BRANCH_SQL, [
    [...new Set(lines.map((l) => l.invoiceId))],
    caller.strictBranchId,
  ]);
  if (outside.length) {
    throw new ForbiddenException('Hóa đơn không thuộc chi nhánh của bạn');
  }
}

/** Hóa đơn cần gắn theo từng phiếu; hóa đơn đã gắn thì lệnh gắn tự bỏ qua. */
function linkItems(
  lines: DebtInvoiceLineInput[],
  debts: Map<string, DebtCaseRow>,
) {
  const byCase = new Map<
    string,
    { invoiceId: string; linkType: 'IN' | 'OUT' }[]
  >();
  for (const { invoiceId, debtId } of lines) {
    const { caseId, direction } = debts.get(debtId)!;
    const items = byCase.get(caseId!) ?? [];
    items.push({
      invoiceId,
      linkType: direction === 'RECEIVABLE' ? 'OUT' : 'IN',
    });
    byCase.set(caseId!, items);
  }
  return byCase;
}
