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
  FlowRejectedException,
  type FlowResult,
  issue,
} from '@/v2/core/flows/base';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import type { CreateCashflowVoucherGarageDto } from '@/v2/modules/cashflow-garage/dto/create-cashflow-voucher-garage.dto';
import { lockGarageVoucherSeries } from '@/v2/modules/cashflow-garage/helpers/garage-voucher-code.helper';
import type { VoucherDebtPartyType } from '@/v2/modules/cashflow-garage/helpers/voucher-debt-lines.rules';
import { GarageDebtsFlowService } from '@/v2/modules/cashflow-garage/services/garage-debts-flow.service';
import { GarageVoucherManagementLinkService } from '@/v2/modules/cashflow-garage/services/garage-voucher-management-link.service';
import {
  type DebtInvoiceLinks,
  DebtInvoicesCommandService,
} from '@/v2/modules/debt-invoices-garage/services/debt-invoices-command.service';

import type {
  SettleDebtDto,
  SettlementPaymentDto,
} from '../dto/case-settlement-request.dto';
import type {
  SettlementEffect,
  SettlementResultData,
} from '../dto/case-settlement-response.types';
import {
  readInvoiceRoom,
  readSettlementDebt,
  readSettlementState,
  readStatements,
  type SettlementDebt,
  type SettlementStatementRow,
} from '../helpers/settlement-state.reader';
import {
  BANK_METHOD,
  CASH_METHOD,
  paymentBlockedReason,
  settlementContent,
  statementBlockedReason,
} from '../rules/settlement-line.rules';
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
  type NettingChange,
  StatementNettingService,
} from './statement-netting.service';

type Context = FlowContext<CaseSettlementEvent>;

/** Lỗi nghiệp vụ của bước con thành `issues` để màn xem trước hiện được; lỗi khác ném thẳng. */
async function guarded<T>(
  context: Context,
  code: string,
  work: () => Promise<T>,
): Promise<T | null> {
  try {
    return await work();
  } catch (error) {
    if (
      !(error instanceof BadRequestException) ||
      error instanceof FlowRejectedException
    ) {
      throw error;
    }
    context.issues.push(issue(code, error.message));
    return null;
  }
}

/**
 * Thu, chi, bổ sung chứng từ cho MỘT khoản nợ của phiếu dịch vụ trong MỘT transaction: phiếu thu chi trừ nợ, gắn
 * sao kê, cấn hóa đơn vào khoản, cấn sao kê với chính hóa đơn đó. Mỗi bước gọi flow đang có, không ghi bảng nào
 * trực tiếp. Tiền chỉ trừ nợ qua phiếu thu chi. Lỗi ở bước nào cũng không còn gì được ghi.
 * Thứ tự khóa: xem `lockCases`.
 */
@Injectable()
export class CaseSettleService extends AbstractFlow<CaseSettlementEvent> {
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

  async settle(
    caller: SettlementCaller,
    dto: SettleDebtDto,
    meta: FlowCommandMeta,
  ): Promise<FlowResult<SettlementResultData>> {
    const { debtId, payment, invoices = [], netting = false } = dto;
    if (!payment && !invoices.length && !netting) {
      throw new BadRequestException('Chọn tiền hoặc hóa đơn cho khoản này');
    }
    await this.access.assertSettle(caller, dto);
    let linked: DebtInvoiceLinks = new Map();
    const result = await this.run(
      {
        operation: 'case-settlement.settle',
        meta,
        payload: {
          branchId: caller.branchId,
          debtId,
          payment,
          invoices,
          ...(netting ? { netting } : {}),
        },
      },
      async (context) => {
        const { manager, issues, dryRun } = context;
        if (payment && payment.kind !== 'VOUCHER') {
          const found = await readSettlementDebt(manager, debtId);
          await lockGarageVoucherSeries(manager, [
            found?.direction === 'PAYABLE' ? 'PAYMENT' : 'RECEIPT',
          ]);
        }
        const debt = await this.locks.lockDebt(
          manager,
          caller.branchId,
          debtId,
          payment?.voucherId,
        );
        const effects: SettlementEffect[] = [];
        const data: SettlementResultData = {
          debtId,
          caseId: debt.caseId,
          voucherId: null,
          effects,
          outstandingBefore: debt.outstanding,
          outstandingAfter: debt.outstanding,
        };
        const failed = () => issues.some((i) => i.severity === 'error');

        const scope = {
          caseIds: [debt.caseId],
          voucherIds: [payment?.voucherId],
          lineIds: [payment?.statementId],
          plannedInvoices: invoices.map((i) => ({ ...i, debtId })),
        };
        const write = async () => {
          if (payment) {
            const line = await this.findStatement(context, payment);
            if (!failed()) {
              data.voucherId = await this.pay(
                context,
                caller,
                debt,
                payment,
                line,
                effects,
                meta,
              );
            }
            if (failed()) return;
          }
          if (invoices.length) {
            linked = await this.addInvoices(
              context,
              caller,
              scope.plannedInvoices,
              effects,
              meta,
            );
          }
        };
        const { change } = await this.netting.track(
          context,
          caller,
          meta,
          scope,
          write,
          [debtId],
        );
        if (failed()) return { data };
        effects.push(...nettingEffects(change));
        if (change.skipped) {
          issues.push(
            issue('NETTING_SKIPPED', NETTING_SKIPPED_MESSAGE, {
              severity: 'warning',
            }),
          );
        }
        const after = await readSettlementDebt(manager, debtId);
        data.outstandingAfter = after?.outstanding ?? debt.outstanding;
        if (dryRun) data.voucherId = payment?.voucherId ?? null;
        return { data };
      },
    );
    await this.invoices.afterLinked(linked);
    return result;
  }

  private async addInvoices(
    context: Context,
    caller: SettlementCaller,
    lines: { invoiceId: string; debtId: string; amount: number }[],
    effects: SettlementEffect[],
    meta: FlowCommandMeta,
  ): Promise<DebtInvoiceLinks> {
    const { linked } = await this.invoices.allocateWithin(
      context,
      caller,
      lines,
      subMeta(meta, 'invoice'),
    );
    const rooms = await readInvoiceRoom(
      context.manager,
      lines.map((l) => l.invoiceId),
    );
    for (const { invoiceId, amount } of lines) {
      effects.push({
        type: 'INVOICE_ALLOCATED',
        invoiceCode: rooms.find((r) => r.id === invoiceId)?.code ?? invoiceId,
        amount,
      });
    }
    return linked;
  }

  private async findStatement(
    context: Context,
    payment: SettlementPaymentDto,
  ): Promise<SettlementStatementRow | null> {
    if (payment.kind === 'CASH') return null;
    const [line] = await readStatements(
      context.manager,
      [payment.statementId!],
      payment.voucherId ?? null,
    );
    if (!line) throw new NotFoundException('Không tìm thấy dòng tiền');
    const reason = statementBlockedReason(line);
    if (reason) context.issues.push(issue('BLOCKED_STATEMENT', reason));
    return line;
  }

  /** Lập phiếu mới, hoặc dùng phiếu đã có, rồi gắn sao kê. Trả id phiếu. */
  private async pay(
    context: Context,
    caller: SettlementCaller,
    debt: SettlementDebt,
    payment: SettlementPaymentDto,
    line: SettlementStatementRow | null,
    effects: SettlementEffect[],
    meta: FlowCommandMeta,
  ): Promise<string | null> {
    const { manager, emit } = context;
    if (payment.kind === 'VOUCHER') {
      const voucherId = payment.voucherId!;
      const { cash } = await readSettlementState(manager, [debt.id]);
      if (
        !cash.some((c) => c.voucherId === voucherId && c.debtId === debt.id)
      ) {
        throw new NotFoundException('Phiếu không trả cho khoản này');
      }
      const voucher = await guarded(context, 'STATEMENT_RULE', () =>
        this.statements.linkWithin(
          manager,
          emit,
          caller.branchId,
          voucherId,
          line!.id,
        ),
      );
      if (!voucher) return null;
      effects.push({
        type: 'STATEMENT_LINKED',
        voucherCode: voucher.voucherCode,
        statementCode: line!.code,
      });
      return voucherId;
    }

    const amount = payment.amount!;
    const reason = paymentBlockedReason(debt, amount);
    if (reason) {
      context.issues.push(issue('PAYMENT_BLOCKED', reason));
      return null;
    }
    const voucher = await guarded(context, 'VOUCHER_RULE', async () => {
      const row = await this.vouchers.recordVoucherWithin(
        manager,
        emit,
        caller.branchId,
        voucherOf(debt, amount, line, payment.transDate, meta.note),
        meta.actorId,
        { extraData: { createdFrom: 'CASE_SETTLEMENT' } },
      );
      if (line) {
        await this.statements.linkWithin(
          manager,
          emit,
          caller.branchId,
          row.id,
          line.id,
        );
      }
      return row;
    });
    if (!voucher) return null;
    effects.push({
      type: 'VOUCHER_CREATED',
      voucherCode: context.dryRun ? null : voucher.voucherCode,
      statementCode: line?.code ?? null,
      amount,
    });
    return voucher.id;
  }
}

export const nettingEffects = (change: NettingChange): SettlementEffect[] => [
  ...change.removed.map((p) => ({ type: 'STATEMENT_UNNETTED' as const, ...p })),
  ...change.added.map((p) => ({ type: 'STATEMENT_NETTED' as const, ...p })),
];

/** Khóa dòng trong sổ cấn trừ tách theo bước, để hai bước của một lệnh không trùng khóa. */
export const subMeta = (
  meta: FlowCommandMeta,
  step: string,
): FlowCommandMeta => ({
  ...meta,
  idempotencyKey:
    meta.idempotencyKey && `case-settlement:${step}:${meta.idempotencyKey}`,
});

/** Phiếu thu chi chỉ trừ đúng khoản đang mở; ngày, hình thức lấy theo dòng tiền. */
function voucherOf(
  debt: SettlementDebt,
  amount: number,
  line: SettlementStatementRow | null,
  transDate: string | undefined,
  note: string | null,
): CreateCashflowVoucherGarageDto {
  const cash = !line || line.sourceType === 'CASH';
  return {
    voucherType: debt.direction === 'RECEIVABLE' ? 'RECEIPT' : 'PAYMENT',
    status: 'PAID',
    amount,
    transDate: line?.date ?? transDate!,
    paymentMethod: cash ? CASH_METHOD : BANK_METHOD,
    paymentContent: settlementContent(debt.partyType)!,
    payerType: debt.partyType === 'INSURER' ? 'BH' : 'KH',
    ...(debt.partyName ? { partnerName: debt.partyName } : {}),
    ...(debt.licensePlate ? { licensePlate: debt.licensePlate } : {}),
    caseSplits: [
      {
        caseId: debt.caseId,
        amount,
        debtLines: [
          {
            partyType: debt.partyType as VoucherDebtPartyType,
            partyKey: debt.partyKey ?? '',
            amount,
          },
        ],
      },
    ],
    ...(note ? { note } : {}),
  };
}
