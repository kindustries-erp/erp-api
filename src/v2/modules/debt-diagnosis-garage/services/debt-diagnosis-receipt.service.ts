import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import {
  AbstractFlow,
  type FlowCommandMeta,
  type FlowResult,
} from '@/v2/core/flows/base';
import type { DebtFlowEvent } from '@/v2/core/flows/debts';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import type { CashflowVoucherGarageRow } from '@/v2/modules/cashflow-garage/dto/cashflow-voucher-garage.types';
import { lockGarageVoucherSeries } from '@/v2/modules/cashflow-garage/helpers/garage-voucher-code.helper';
import { GarageDebtsFlowEventsService } from '@/v2/modules/cashflow-garage/services/garage-debts-flow-events.service';
import { GarageDebtsFlowService } from '@/v2/modules/cashflow-garage/services/garage-debts-flow.service';
import { GarageVoucherManagementLinkService } from '@/v2/modules/cashflow-garage/services/garage-voucher-management-link.service';
import type { CreateReceiptFromLineDto } from '../dto/create-receipt-from-line.dto';
import {
  assertLineUnused,
  buildReceiptFromLine,
  type ReceiptDebt,
  type ReceiptLine,
} from '../helpers/diagnosis-receipt.rules';
import {
  LOCK_RECEIPT_DEBTS_SQL,
  RECEIPT_DEBTS_SQL,
  RECEIPT_LINE_SQL,
  RECEIPT_LINE_VOUCHERS_SQL,
} from '../helpers/diagnosis-receipt.sql';

/**
 * Lập phiếu thu từ một dòng tiền trong chat: ghi phiếu, trừ nợ các phiếu dịch vụ và gắn dòng tiền trong
 * MỘT transaction. Thứ tự khóa: dãy số phiếu, khoản nợ rồi tới dòng tiền.
 */
@Injectable()
export class DebtDiagnosisReceiptService extends AbstractFlow<DebtFlowEvent> {
  constructor(
    protected readonly dataSource: DataSource,
    protected readonly events: GarageDebtsFlowEventsService,
    protected readonly idempotency: FlowIdempotencyStore,
    private readonly vouchers: GarageDebtsFlowService,
    private readonly links: GarageVoucherManagementLinkService,
  ) {
    super();
  }

  create(
    branchId: string | undefined,
    dto: CreateReceiptFromLineDto,
    meta: FlowCommandMeta,
  ): Promise<FlowResult<CashflowVoucherGarageRow>> {
    return this.run(
      {
        operation: 'debt-diagnosis.receipt',
        meta,
        payload: { branchId, dto },
      },
      async ({ manager, emit }) => {
        // Khóa dãy số trước công nợ, cùng thứ tự với lệnh tạo phiếu thu thường
        await lockGarageVoucherSeries(manager, ['RECEIPT']);
        const line = await this.findLine(manager, dto.managementId, branchId);
        await this.assertUnused(manager, line);
        const caseIds = dto.caseSplits.map((s) => s.caseId);
        await manager.query(LOCK_RECEIPT_DEBTS_SQL, [caseIds]);
        const debts = await manager.query<ReceiptDebt[]>(RECEIPT_DEBTS_SQL, [
          caseIds,
        ]);
        const voucher = await this.vouchers.recordVoucherWithin(
          manager,
          emit,
          branchId,
          buildReceiptFromLine(line, debts, dto),
          meta.actorId,
          { extraData: { createdFrom: 'DEBT_DIAGNOSIS' } },
        );
        const linked = await this.links.linkWithin(
          manager,
          emit,
          branchId,
          voucher.id,
          line.id,
        );
        // Dòng tiền đã khóa: kiểm lại để hai người lập cùng lúc chỉ ra một phiếu.
        await this.assertUnused(manager, line, voucher.id);
        return { data: linked };
      },
    );
  }

  private async findLine(
    manager: EntityManager,
    id: string,
    branchId?: string,
  ): Promise<ReceiptLine> {
    const [line] = await manager.query<ReceiptLine[]>(RECEIPT_LINE_SQL, [
      id,
      branchId ?? null,
    ]);
    if (!line) throw new NotFoundException('Không tìm thấy dòng tiền');
    return line;
  }

  private async assertUnused(
    manager: EntityManager,
    line: ReceiptLine,
    exceptVoucherId: string | null = null,
  ): Promise<void> {
    assertLineUnused(
      line,
      await manager.query<{ code: string }[]>(RECEIPT_LINE_VOUCHERS_SQL, [
        line.id,
        exceptVoucherId,
      ]),
    );
  }
}
