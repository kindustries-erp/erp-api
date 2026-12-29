import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource, type EntityManager } from 'typeorm';

import { CASE_LINKED_PAYMENT_CONTENTS } from '../rules/cashflow-payment.rules';
import { branchWhere } from '@/v2/core/platform/branches';
import {
  AbstractFlow,
  type FlowCommandMeta,
  type FlowResult,
  issue,
} from '@/v2/core/flows/base';
import {
  toMoney,
  type DebtAllocation,
  type DebtFlowEvent,
} from '@/v2/core/flows/debts';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import { CashflowVoucherGarageCommandService } from '../services/cashflow-voucher-garage-command.service';
import { DebtAllocationGarage } from '../entities/debt-allocation-garage.entity';
import { DebtGarage } from '../entities/debt-garage.entity';
import { readDebtBalance } from '../helpers/garage-debt-balances.reader';
import { GarageDebtSettlementService } from '../services/garage-debt-settlement.service';
import type { AllocateDebtDto } from '../dto/allocate-debt.dto';
import type { GarageFlowEvent } from '../ports/statement-netting.port';
import {
  GARAGE_DEBTS_FLOW_EVENTS,
  GarageDebtsFlowEventsService,
} from './garage-debts-flow-events.service';
import { StatementNettingGate } from './statement-netting.gate';

/** Kết quả phân bổ tay: `data` là dòng sổ vừa ghi; null khi chạy thử mà vi phạm luật phân bổ. */
export type GarageDebtAllocationResult = FlowResult<DebtAllocation | null>;

/**
 * Khóa của dòng sổ. Sổ dùng chung một cột khóa cho mọi nguồn nên mỗi lệnh có tiền tố riêng; chống ghi
 * trùng cho lệnh tay do `AbstractFlow` lo. Chạy thử dùng khóa ngẫu nhiên để không trúng dòng đã ghi thật.
 */
const ledgerKey = (
  prefix: 'manual' | 'manual-reverse',
  { idempotencyKey, dryRun }: FlowCommandMeta,
): string => `${prefix}:${(dryRun ? null : idempotencyKey) ?? randomUUID()}`;

/**
 * Phân bổ thủ công và đảo phân bổ. Mỗi lệnh một transaction; sổ nợ chỉ đổi qua cổng settlement.
 * Vi phạm luật phân bổ thành `issues` (400); 404 và 409 (phân bổ đã đảo) ném thẳng.
 */
@Injectable()
export class GarageDebtAllocationFlowService extends AbstractFlow<GarageFlowEvent> {
  constructor(
    protected readonly dataSource: DataSource,
    protected readonly events: GarageDebtsFlowEventsService,
    protected readonly idempotency: FlowIdempotencyStore,
    private readonly netting: StatementNettingGate,
    private readonly vouchers: CashflowVoucherGarageCommandService,
    private readonly settlement: GarageDebtSettlementService,
  ) {
    super();
  }

  allocate(
    branchId: string | undefined,
    dto: AllocateDebtDto,
    meta: FlowCommandMeta,
  ): Promise<GarageDebtAllocationResult> {
    const operation = 'garage-debt.allocate';
    const amount = toMoney(dto.amount);
    return this.run<DebtAllocation | null>(
      { operation, meta, payload: { branchId, dto } },
      async (context) => {
        const { manager, emit, issues } = context;
        const debt = await manager.getRepository(DebtGarage).findOne({
          where: { id: dto.debtId, ...branchWhere(branchId), isDeleted: false },
        });
        if (!debt) throw new NotFoundException('Không có khoản nợ');
        const reject = async (message: string) => {
          issues.push(issue('ALLOCATION_RULE', message));
          const balances = await readDebtBalance(
            manager,
            debt.id,
            amount,
            false,
          );
          return { data: null, balances };
        };

        const scope = { voucherIds: [dto.voucherId], debtIds: [dto.debtId] };
        const write = async () => {
          const broken = await this.checkRules(manager, branchId, dto, debt);
          if (broken) return reject(broken);
          const { allocation } = await this.settlement.apply(manager, {
            debtId: dto.debtId,
            sourceType: dto.sourceType ?? 'MANUAL',
            sourceId: dto.sourceId ?? null,
            amount: dto.amount,
            idempotencyKey: ledgerKey('manual', meta),
            voucherId: dto.voucherId ?? null,
            payerType: dto.payerType,
            transDate: dto.transDate ?? null,
            actorId: meta.actorId,
            allowOverpay: dto.allowOverpay,
          });
          this.notify(emit, allocation.id, debt.caseId);
          return {
            data: allocation,
            balances: await readDebtBalance(manager, debt.id, amount, true),
          };
        };
        try {
          return await this.netting.around(context, meta, scope, write);
        } catch (error) {
          // Cổng settlement báo vượt số dư bằng 409; với lệnh tay đây là lỗi nhập.
          if (!(error instanceof ConflictException)) throw error;
          return reject(error.message);
        }
      },
    );
  }

  reverseAllocation(
    branchId: string | undefined,
    allocationId: string,
    meta: FlowCommandMeta,
  ): Promise<GarageDebtAllocationResult> {
    const operation = 'garage-debt.reverse';
    return this.run<DebtAllocation | null>(
      { operation, meta, payload: { branchId, allocationId } },
      async (context) => {
        const { manager, emit } = context;
        const found = await manager
          .getRepository(DebtAllocationGarage)
          .findOne({ where: { id: allocationId, ...branchWhere(branchId) } });
        if (!found) throw new NotFoundException('Không có phân bổ');
        const debt = await manager
          .getRepository(DebtGarage)
          .findOne({ where: { id: found.debtId } });
        const { allocation } = await this.netting.around(
          context,
          meta,
          { voucherIds: [found.voucherId], debtIds: [found.debtId] },
          () =>
            this.settlement.reverse(manager, {
              allocationId,
              idempotencyKey: ledgerKey('manual-reverse', meta),
              actorId: meta.actorId,
            }),
        );
        this.notify(emit, allocation.id, debt?.caseId);
        return {
          data: allocation,
          balances: await readDebtBalance(
            manager,
            found.debtId,
            -allocation.amount,
            true,
          ),
        };
      },
    );
  }

  /** Luật phân bổ tay; trả câu lỗi đầu tiên hoặc null. Có phiếu nguồn thì khóa phiếu trước khoản nợ. */
  private async checkRules(
    manager: EntityManager,
    branchId: string | undefined,
    dto: AllocateDebtDto,
    debt: DebtGarage,
  ): Promise<string | null> {
    if (debt.partyType.startsWith('COMMISSION_')) {
      return 'Dòng nợ hoa hồng chỉ trừ bằng phiếu chi 6.1 hoặc 6.2';
    }
    if (!dto.voucherId) return null;
    const voucher = await this.vouchers.lock(manager, dto.voucherId, branchId);
    if (voucher.status !== 'PAID') {
      return 'Chỉ phân bổ từ phiếu đã thu chi (PAID)';
    }
    if (CASE_LINKED_PAYMENT_CONTENTS.includes(voucher.paymentContent ?? '')) {
      return `Phiếu "${voucher.paymentContent}" không phân bổ tay vào công nợ`;
    }
    const used = await manager
      .getRepository(DebtAllocationGarage)
      .createQueryBuilder('a')
      .select('COALESCE(SUM(a.amount), 0)', 'sum')
      .where('a.voucherId = :id AND a.reversedAt IS NULL', {
        id: dto.voucherId,
      })
      .getRawOne<{ sum: string }>();
    return toMoney(used?.sum) + toMoney(dto.amount) > toMoney(voucher.amount)
      ? 'Tổng phân bổ vượt số tiền của phiếu'
      : null;
  }

  private notify(
    emit: (event: DebtFlowEvent) => void,
    allocationId: string,
    caseId?: string | null,
  ): void {
    emit({
      type: GARAGE_DEBTS_FLOW_EVENTS.allocationChanged,
      documentType: 'DEBT_ALLOCATION_GARAGE',
      documentId: allocationId,
      payload: { caseIds: caseId ? [caseId] : [] },
    });
  }
}
