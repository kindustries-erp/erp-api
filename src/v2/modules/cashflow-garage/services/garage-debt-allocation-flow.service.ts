import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

import { CASE_LINKED_PAYMENT_CONTENTS } from '../rules/cashflow-payment.rules';
import { branchWhere } from '@/v2/core/platform/branches';
import { AbstractFlow, internalFlowMeta } from '@/v2/core/flows/base';
import {
  toMoney,
  type DebtFlowEvent,
  type DebtSettlementResult,
} from '@/v2/core/flows/debts';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import { CashflowVoucherGarageCommandService } from '../services/cashflow-voucher-garage-command.service';
import { DebtAllocationGarage } from '../entities/debt-allocation-garage.entity';
import { DebtGarage } from '../entities/debt-garage.entity';
import { GarageDebtSettlementService } from '../services/garage-debt-settlement.service';
import type { AllocateDebtDto } from '../dto/allocate-debt.dto';
import {
  GARAGE_DEBTS_FLOW_EVENTS,
  GarageDebtsFlowEventsService,
} from './garage-debts-flow-events.service';

/** Phân bổ thủ công và đảo phân bổ. Mỗi lệnh một transaction; sổ nợ chỉ đổi qua cổng settlement. */
@Injectable()
export class GarageDebtAllocationFlowService extends AbstractFlow<DebtFlowEvent> {
  constructor(
    protected readonly dataSource: DataSource,
    protected readonly events: GarageDebtsFlowEventsService,
    protected readonly idempotency: FlowIdempotencyStore,
    private readonly vouchers: CashflowVoucherGarageCommandService,
    private readonly settlement: GarageDebtSettlementService,
  ) {
    super();
  }

  allocate(
    branchId: string | undefined,
    dto: AllocateDebtDto,
    idempotencyKey: string,
    actorId: string | null,
  ): Promise<DebtSettlementResult> {
    return this.inTransaction(
      'garage-debt.allocate',
      actorId,
      async (manager, emit) => {
        const debt = await manager.getRepository(DebtGarage).findOne({
          where: { id: dto.debtId, ...branchWhere(branchId), isDeleted: false },
        });
        if (!debt) throw new NotFoundException('Không có khoản nợ');
        if (debt.partyType.startsWith('COMMISSION_')) {
          throw new ConflictException(
            'Dòng nợ hoa hồng chỉ trừ bằng phiếu chi 6.1 hoặc 6.2',
          );
        }

        if (dto.voucherId) {
          const voucher = await this.vouchers.lock(
            manager,
            dto.voucherId,
            branchId,
          );
          if (voucher.status !== 'PAID') {
            throw new ConflictException(
              'Chỉ phân bổ từ phiếu đã thu chi (PAID)',
            );
          }
          if (
            CASE_LINKED_PAYMENT_CONTENTS.includes(voucher.paymentContent ?? '')
          ) {
            throw new ConflictException(
              `Phiếu "${voucher.paymentContent}" không phân bổ tay vào công nợ`,
            );
          }
          const used = await manager
            .getRepository(DebtAllocationGarage)
            .createQueryBuilder('a')
            .select('COALESCE(SUM(a.amount), 0)', 'sum')
            .where('a.voucherId = :id AND a.reversedAt IS NULL', {
              id: dto.voucherId,
            })
            .getRawOne<{ sum: string }>();
          if (
            toMoney(used?.sum) + toMoney(dto.amount) >
            toMoney(voucher.amount)
          ) {
            throw new ConflictException('Tổng phân bổ vượt số tiền của phiếu');
          }
        }

        const result = await this.settlement.apply(manager, {
          debtId: dto.debtId,
          sourceType: dto.sourceType ?? 'MANUAL',
          sourceId: dto.sourceId ?? null,
          amount: dto.amount,
          idempotencyKey,
          voucherId: dto.voucherId ?? null,
          payerType: dto.payerType,
          transDate: dto.transDate ?? null,
          actorId,
          allowOverpay: dto.allowOverpay,
        });
        this.notify(emit, result, debt.caseId);
        return result;
      },
    );
  }

  reverseAllocation(
    branchId: string | undefined,
    allocationId: string,
    idempotencyKey: string,
    actorId: string | null,
  ): Promise<DebtSettlementResult> {
    return this.inTransaction(
      'garage-debt.reverse',
      actorId,
      async (manager, emit) => {
        const allocation = await manager
          .getRepository(DebtAllocationGarage)
          .findOne({ where: { id: allocationId, ...branchWhere(branchId) } });
        if (!allocation) throw new NotFoundException('Không có phân bổ');
        const debt = await manager
          .getRepository(DebtGarage)
          .findOne({ where: { id: allocation.debtId } });
        const result = await this.settlement.reverse(manager, {
          allocationId,
          idempotencyKey,
          actorId,
        });
        this.notify(emit, result, debt?.caseId);
        return result;
      },
    );
  }

  /** Chạy trong một transaction; khóa chống ghi trùng hiện nằm ở sổ phân bổ (`idempotency_key`). */
  private async inTransaction<T>(
    operation: string,
    actorId: string | null,
    work: (
      manager: EntityManager,
      emit: (event: DebtFlowEvent) => void,
    ) => Promise<T>,
  ): Promise<T> {
    const result = await this.run(
      { operation, meta: internalFlowMeta(actorId), payload: null },
      async ({ manager, emit }) => ({ data: await work(manager, emit) }),
    );
    return result.data;
  }

  private notify(
    emit: (event: DebtFlowEvent) => void,
    result: DebtSettlementResult,
    caseId?: string | null,
  ): void {
    if (result.replayed) return;
    emit({
      type: GARAGE_DEBTS_FLOW_EVENTS.allocationChanged,
      documentType: 'DEBT_ALLOCATION_GARAGE',
      documentId: result.allocation.id,
      payload: { caseIds: caseId ? [caseId] : [] },
    });
  }
}
