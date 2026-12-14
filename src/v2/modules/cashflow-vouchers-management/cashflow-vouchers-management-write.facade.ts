import { Injectable, Logger } from '@nestjs/common';

import { ErpAction } from '@/v2/core/rbac-core';

import type { CashflowManagementCaller } from './cashflow-vouchers-management.facade';
import type {
  CreateManualCashflowDto,
  UpdateCashflowManagementDto,
} from './dto/cashflow-management-command.dto';
import type { ImportCashflowStatementDto } from './dto/cashflow-master-query.dto';
import type { PostCashflowManagementDto } from './dto/cashflow-posting.dto';
import { toCashflowManagementRow } from './helpers/cashflow-management.mapper';
import type { StatementFile } from './legacy/legacy-statement-parsers';
import { CashflowImportService } from './services/cashflow-import.service';
import { CashflowManagementCommandService } from './services/cashflow-management-command.service';
import { CashflowManagementQueryService } from './services/cashflow-management-query.service';
import { CashflowPartnerJournalService } from './services/cashflow-partner-journal.service';
import { CashflowPostingService } from './services/cashflow-posting.service';
import { CashflowSourceAccessService } from './services/cashflow-source-access.service';

/**
 * Facade ghi dòng tiền v2. Kiểm quyền theo nguồn (BANK -> BANK_STATEMENTS, CASH -> CASH_STATEMENTS) và hành động
 * trước mỗi lệnh; ghi log có user cho hạch toán, gỡ hạch toán và rollback lô.
 */
@Injectable()
export class CashflowVouchersManagementWriteFacade {
  private readonly logger = new Logger(
    CashflowVouchersManagementWriteFacade.name,
  );

  constructor(
    private readonly commands: CashflowManagementCommandService,
    private readonly imports: CashflowImportService,
    private readonly posting: CashflowPostingService,
    private readonly query: CashflowManagementQueryService,
    private readonly access: CashflowSourceAccessService,
    private readonly journals: CashflowPartnerJournalService,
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
    return toCashflowManagementRow(
      await this.commands.createManual(dto, caller.userId),
    );
  }

  async update(
    caller: CashflowManagementCaller,
    id: string,
    dto: UpdateCashflowManagementDto,
  ) {
    await this.guard(caller, id, ErpAction.UPDATE);
    const saved = await this.commands.update(id, dto, caller.branchId);
    // Web chỉ gửi trường đã đổi, nên có `partnerId` nghĩa là đối tượng vừa đổi.
    if (dto.partnerId !== undefined) await this.journals.refresh([id]);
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

  async import(
    caller: CashflowManagementCaller,
    files: StatementFile[],
    dto: ImportCashflowStatementDto,
  ) {
    await this.access.assertSource(
      caller.userId,
      dto.cashBookId ? 'CASH' : 'BANK',
      ErpAction.CREATE,
    );
    return this.imports.import(
      files,
      { ...dto, branchId: dto.branchId ?? caller.branchId },
      caller.userId,
    );
  }

  async rollbackBatch(caller: CashflowManagementCaller, importBatchId: string) {
    const source = await this.query.sourceTypeOfBatch(importBatchId);
    await this.access.assertSource(caller.userId, source, ErpAction.DELETE);
    const result = await this.imports.rollbackBatch(
      importBatchId,
      caller.branchId,
    );
    this.logger.log(
      `user=${caller.userId} rollback lô ${importBatchId} (${result.rolledBackCount} dòng)`,
    );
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
