import { Injectable, Logger } from '@nestjs/common';

import { FlowEventBus } from '@/v2/core/platform/flow-events';
import { ErpAction } from '@/v2/core/platform/rbac';

import type { CashflowManagementCaller } from './cashflow-vouchers-management.facade';
import type {
  CreateManualCashflowDto,
  UpdateCashflowManagementDto,
} from './dto/cashflow-management-command.dto';
import type { PostCashflowManagementDto } from './dto/cashflow-posting.dto';
import { toCashflowManagementRow } from './helpers/cashflow-management.mapper';
import { CashflowManagementCommandService } from './services/cashflow-management-command.service';
import { CashflowManagementQueryService } from './services/cashflow-management-query.service';
import { CashflowPostingService } from './services/cashflow-posting.service';
import { CashflowMasterBalanceService } from './services/cashflow-master-balance.service';
import { CashflowSourceAccessService } from './services/cashflow-source-access.service';

/**
 * Facade ghi dòng tiền v2. Kiểm quyền theo nguồn (BANK -> BANK_STATEMENTS, CASH -> CASH_STATEMENTS) và hành động
 * trước mỗi lệnh; ghi log có user cho hạch toán và gỡ hạch toán.
 */
@Injectable()
export class CashflowVouchersManagementWriteFacade {
  private readonly logger = new Logger(
    CashflowVouchersManagementWriteFacade.name,
  );

  constructor(
    private readonly commands: CashflowManagementCommandService,
    private readonly posting: CashflowPostingService,
    private readonly query: CashflowManagementQueryService,
    private readonly access: CashflowSourceAccessService,
    private readonly bus: FlowEventBus,
    private readonly balances: CashflowMasterBalanceService,
  ) {}

  async createManual(
    caller: CashflowManagementCaller,
    dto: CreateManualCashflowDto,
  ) {
    await this.access.assertSource(
      caller.userId,
      dto.sourceType,
      ErpAction.CREATE,
    );
    // Khóa chi nhánh: tài khoản / sổ quỹ phải của chi nhánh đó, dòng chưa chọn chi nhánh nhận chi nhánh đó.
    const scope = caller.strictBranchId;
    await this.balances.assertOwnerInBranch(
      dto.sourceType,
      dto.bankAccountId ?? dto.cashBookId,
      scope,
    );
    const scoped =
      scope && !dto.branchIds?.length ? { ...dto, branchIds: [scope] } : dto;
    return toCashflowManagementRow(
      await this.commands.createManual(scoped, caller.userId),
    );
  }

  async update(
    caller: CashflowManagementCaller,
    id: string,
    dto: UpdateCashflowManagementDto,
  ) {
    await this.guard(caller, id, ErpAction.UPDATE);
    const saved = await this.commands.update(id, dto, caller.branchId);
    await this.bus.publish([
      {
        type: 'DOCUMENT_CHANGED',
        scope: 'CASHFLOW',
        ids: [id],
        actorId: caller.userId,
      },
    ]);
    return toCashflowManagementRow(saved);
  }

  async getPosting(caller: CashflowManagementCaller, id: string) {
    await this.guard(caller, id, ErpAction.READ);
    return this.posting.getPosting(id, caller.branchId);
  }

  async post(
    caller: CashflowManagementCaller,
    id: string,
    dto: PostCashflowManagementDto,
  ) {
    await this.guard(caller, id, ErpAction.UPDATE);
    const result = await this.posting.post(
      id,
      dto,
      caller.branchId,
      caller.userId,
    );
    this.logger.log(
      `user=${caller.userId} hạch toán dòng tiền ${id} (${dto.lines.length} dòng)`,
    );
    return result;
  }

  async unpost(caller: CashflowManagementCaller, id: string) {
    await this.guard(caller, id, ErpAction.UPDATE);
    const result = await this.posting.unpost(id, caller.branchId);
    this.logger.log(`user=${caller.userId} gỡ hạch toán dòng tiền ${id}`);
    return result;
  }

  private async guard(
    caller: CashflowManagementCaller,
    id: string,
    action: ErpAction,
  ) {
    const source = await this.query.sourceTypeOf(id, caller.branchId);
    await this.access.assertSource(caller.userId, source, action);
  }
}
