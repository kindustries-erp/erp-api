import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

import {
  AbstractFlow,
  type FlowCommandMeta,
  type FlowContext,
  type FlowResult,
  issue,
} from '@/v2/core/flows/base';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import { GarageDebtsFlowService } from '@/v2/modules/cashflow-garage/services/garage-debts-flow.service';
import { GarageVoucherManagementLinkService } from '@/v2/modules/cashflow-garage/services/garage-voucher-management-link.service';
import { DebtInvoicesCommandService } from '@/v2/modules/debt-invoices-garage/services/debt-invoices-command.service';

import type { ReleaseDebtDto } from '../dto/case-settlement-request.dto';
import type {
  SettlementEffect,
  SettlementResultData,
} from '../dto/case-settlement-response.types';
import {
  readInvoiceRoom,
  readSettlementDebt,
  readSettlementLines,
  readSettlementState,
  type SettlementInvoiceRow,
  type SettlementState,
} from '../helpers/settlement-state.reader';
import { nettingEffects, subMeta } from './case-settle.service';
import {
  CaseSettlementAccessService,
  type SettlementCaller,
} from './case-settlement-access.service';
import {
  type CaseSettlementEvent,
  CaseSettlementEventsService,
} from './case-settlement-events.service';
import { SettlementLockService } from './settlement-lock.service';
import {
  NETTING_SKIPPED_MESSAGE,
  StatementNettingService,
} from './statement-netting.service';

/**
 * Gỡ chứng từ khỏi một khoản nợ trong MỘT transaction: gỡ sao kê khỏi phiếu, hủy phiếu, hoặc gỡ hóa đơn. Phần
 * sao kê cấn hóa đơn của khoản được gỡ theo; phần của khoản khác giữ nguyên. Gỡ sao kê và hóa đơn không đổi
 * công nợ, chỉ hủy phiếu mới làm nợ tăng lại. Thứ tự khóa: xem `lockCases`.
 */
@Injectable()
export class CaseReleaseService extends AbstractFlow<CaseSettlementEvent> {
  constructor(
    protected readonly dataSource: DataSource,
    protected readonly events: CaseSettlementEventsService,
    protected readonly idempotency: FlowIdempotencyStore,
    private readonly access: CaseSettlementAccessService,
    private readonly locks: SettlementLockService,
    private readonly vouchers: GarageDebtsFlowService,
    private readonly statements: GarageVoucherManagementLinkService,
    private readonly invoices: DebtInvoicesCommandService,
    private readonly netting: StatementNettingService,
  ) {
    super();
  }

  async release(
    caller: SettlementCaller,
    dto: ReleaseDebtDto,
    meta: FlowCommandMeta,
  ): Promise<FlowResult<SettlementResultData>> {
    const { debtId, voucherId, cancelVoucher = false } = dto;
    const allocationIds = [...new Set(dto.allocationIds ?? [])].sort();
    if (!voucherId && !allocationIds.length) {
      throw new BadRequestException('Chọn chứng từ cần gỡ');
    }
    await this.access.assertRelease(caller, dto);
    return this.run(
      {
        operation: 'case-settlement.release',
        meta,
        payload: {
          branchId: caller.branchId,
          debtId,
          voucherId,
          cancelVoucher,
          allocationIds,
        },
      },
      async (context) => {
        const { manager } = context;
        const debt = await this.locks.lockDebt(
          manager,
          caller.branchId,
          debtId,
          voucherId,
        );
        const state = await this.readState(context, debtId, voucherId);
        const picked = pickInvoices(state, debtId, allocationIds);
        const effects: SettlementEffect[] = [];
        const write = async () => {
          if (voucherId) {
            await this.releaseVoucher(
              context,
              caller,
              state,
              { debtId, voucherId, cancelVoucher },
              meta,
              effects,
            );
          }
          if (picked.length) {
            await this.releaseInvoices(context, caller, picked, meta, effects);
          }
        };
        const scope = { caseIds: [debt.caseId], voucherIds: [voucherId] };
        const { change } = await this.netting.track(
          context,
          caller,
          meta,
          scope,
          write,
        );
        effects.push(...nettingEffects(change));
        if (change.skipped) {
          context.issues.push(
            issue('NETTING_SKIPPED', NETTING_SKIPPED_MESSAGE, {
              severity: 'warning',
            }),
          );
        }
        const after = await readSettlementDebt(manager, debtId);
        return {
          data: {
            debtId,
            caseId: debt.caseId,
            voucherId: voucherId ?? null,
            effects,
            outstandingBefore: debt.outstanding,
            outstandingAfter: after?.outstanding ?? debt.outstanding,
          },
        };
      },
    );
  }

  /** Phiếu trả nhiều khoản thì đọc cả các khoản đó: gỡ phiếu ảnh hưởng tất cả. */
  private async readState(
    { manager }: FlowContext<CaseSettlementEvent>,
    debtId: string,
    voucherId: string | undefined,
  ): Promise<SettlementState> {
    const state = await readSettlementState(manager, [debtId]);
    if (!voucherId) return state;
    const line = state.cash.find(
      (c) => c.voucherId === voucherId && c.debtId === debtId,
    );
    if (!line) throw new NotFoundException('Phiếu không trả cho khoản này');
    return state;
  }

  private async releaseInvoices(
    context: FlowContext<CaseSettlementEvent>,
    caller: SettlementCaller,
    picked: SettlementInvoiceRow[],
    meta: FlowCommandMeta,
    effects: SettlementEffect[],
  ): Promise<void> {
    await this.invoices.releaseWithin(
      context,
      caller,
      picked.map((i) => i.allocationId),
      subMeta(meta, 'invoice'),
    );
    const rooms = await readInvoiceRoom(
      context.manager,
      picked.map((i) => i.invoiceId),
    );
    for (const { invoiceId, amount } of picked) {
      effects.push({
        type: 'INVOICE_RELEASED',
        invoiceCode: rooms.find((r) => r.id === invoiceId)?.code ?? invoiceId,
        amount,
      });
    }
  }

  private async releaseVoucher(
    context: FlowContext<CaseSettlementEvent>,
    caller: SettlementCaller,
    state: SettlementState,
    target: { debtId: string; voucherId: string; cancelVoucher: boolean },
    meta: FlowCommandMeta,
    effects: SettlementEffect[],
  ): Promise<void> {
    const { manager, emit } = context;
    const { debtId, voucherId, cancelVoucher } = target;
    const own = state.cash.filter((c) => c.voucherId === voucherId);
    const lineId = own[0].lineId;
    if (!lineId && !cancelVoucher) {
      throw new BadRequestException('Phiếu chưa gắn sao kê');
    }
    const otherDebts = new Set(
      own.map((c) => c.debtId).filter((id) => id !== debtId),
    ).size;
    if (lineId) {
      const row = await this.statements.unlinkWithin(
        manager,
        emit,
        caller.branchId,
        voucherId,
      );
      const [line] = await readSettlementLines(manager, [lineId]);
      effects.push({
        type: 'STATEMENT_UNLINKED',
        voucherCode: row.voucherCode,
        statementCode: line?.code ?? lineId,
        otherDebts,
      });
    }
    if (!cancelVoucher) return;
    const row = await this.vouchers.changeVoucherStatusWithin(
      manager,
      emit,
      caller.branchId,
      voucherId,
      'CANCELLED',
      meta.actorId,
    );
    effects.unshift({
      type: 'VOUCHER_CANCELLED',
      voucherCode: row.voucherCode,
      amount: Number(row.amount),
      otherDebts,
    });
  }
}

/** Gỡ hóa đơn là gỡ mọi lần cấn của hóa đơn đó vào khoản này. */
function pickInvoices(
  state: SettlementState,
  debtId: string,
  allocationIds: string[],
): SettlementInvoiceRow[] {
  const own = state.invoices.filter((i) => i.debtId === debtId);
  const wanted = new Set(
    own
      .filter((i) => allocationIds.includes(i.allocationId))
      .map((i) => i.invoiceId),
  );
  if (allocationIds.some((id) => !own.some((i) => i.allocationId === id))) {
    throw new NotFoundException('Không tìm thấy lần cấn hóa đơn cần gỡ');
  }
  return own.filter((i) => wanted.has(i.invoiceId));
}
