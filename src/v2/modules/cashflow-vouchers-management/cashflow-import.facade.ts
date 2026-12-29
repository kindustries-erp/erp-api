import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';

import { ErpAction } from '@/v2/core/platform/rbac';

import type { CashflowManagementCaller } from './cashflow-vouchers-management.facade';
import type {
  CashflowImportTargetDto,
  ImportCashflowStatementDto,
  PreviewCashflowStatementDto,
  QueryCashflowImportBatchesDto,
} from './dto/cashflow-import.dto';
import type { StatementFile } from './helpers/statement-parsers';
import { buildStatementTemplate } from './import/statement-template.builder';
import { CashflowImportService } from './services/cashflow-import.service';
import { CashflowImportBatchService } from './services/cashflow-import-batch.service';
import { CashflowImportPreviewService } from './services/cashflow-import-preview.service';
import { CashflowImportReaderService } from './services/cashflow-import-reader.service';
import { CashflowMasterBalanceService } from './services/cashflow-master-balance.service';
import { CashflowSourceAccessService } from './services/cashflow-source-access.service';
import { CashflowStatementGapService } from './services/cashflow-statement-gap.service';

const sourceOf = (target: CashflowImportTargetDto) =>
  target.cashBookId ? 'CASH' : 'BANK';

/** Facade import sao kê: file mẫu, kiểm tra, ghi, lịch sử, hoàn tác. Kiểm quyền theo nguồn trước mỗi lệnh. */
@Injectable()
export class CashflowImportFacade {
  private readonly logger = new Logger(CashflowImportFacade.name);

  constructor(
    private readonly reader: CashflowImportReaderService,
    private readonly previews: CashflowImportPreviewService,
    private readonly imports: CashflowImportService,
    private readonly batches: CashflowImportBatchService,
    private readonly access: CashflowSourceAccessService,
    private readonly gaps: CashflowStatementGapService,
    private readonly balances: CashflowMasterBalanceService,
  ) {}

  async template(
    caller: CashflowManagementCaller,
    dto: CashflowImportTargetDto,
  ) {
    await this.assert(caller, dto, ErpAction.CREATE);
    const account = await this.reader.account(dto);
    const name = account.label.replace(/[\\/:*?"<>|\s]+/g, '_');
    return {
      fileName: `Mau_import_sao_ke_${name}.xlsx`,
      buffer: await buildStatementTemplate(account.label),
    };
  }

  async preview(
    caller: CashflowManagementCaller,
    files: StatementFile[],
    dto: PreviewCashflowStatementDto,
  ) {
    await this.assert(caller, dto, ErpAction.CREATE);
    return this.previews.preview(files, dto);
  }

  async import(
    caller: CashflowManagementCaller,
    files: StatementFile[],
    dto: ImportCashflowStatementDto,
  ) {
    await this.assert(caller, dto, ErpAction.CREATE);
    const { skipKeys, ...target } = dto;
    const result = await this.imports.import(
      files,
      {
        ...target,
        branchId: caller.strictBranchId ?? dto.branchId ?? caller.branchId,
      },
      caller.userId,
      skipKeys,
    );
    const filesStored = await this.batches.storeFiles(
      result.importBatchId,
      files,
      caller.userId || null,
    );
    return { ...result, filesStored };
  }

  /** Khoảng thiếu sao kê hiện tại của tài khoản hoặc sổ quỹ. */
  async findGaps(
    caller: CashflowManagementCaller,
    dto: CashflowImportTargetDto,
  ) {
    await this.assert(caller, dto, ErpAction.READ);
    return this.gaps.find(await this.reader.account(dto));
  }

  async listBatches(
    caller: CashflowManagementCaller,
    dto: QueryCashflowImportBatchesDto,
  ) {
    const { bankAccountId, cashBookId, page, pageSize } = dto;
    const accountId = bankAccountId ?? cashBookId;
    if (!accountId || (bankAccountId && cashBookId)) {
      throw new BadRequestException(
        'Chọn đúng một trong bankAccountId hoặc cashBookId',
      );
    }
    await this.assert(caller, dto, ErpAction.READ);
    return this.batches.list({
      sourceType: sourceOf(dto),
      accountId,
      branchId: caller.branchId,
      page,
      pageSize,
    });
  }

  async readFile(
    caller: CashflowManagementCaller,
    batchId: string,
    fileId: string,
  ) {
    const source = await this.batches.sourceTypeOf(batchId, caller.branchId);
    await this.access.assertSource(caller.userId, source, ErpAction.READ);
    return this.batches.readFile(batchId, fileId);
  }

  async rollbackBatch(caller: CashflowManagementCaller, batchId: string) {
    const source = await this.batches.sourceTypeOf(batchId, caller.branchId);
    await this.access.assertSource(caller.userId, source, ErpAction.DELETE);
    const result = await this.imports.rollbackBatch(
      batchId,
      caller.branchId,
      caller.userId,
    );
    this.logger.log(
      `user=${caller.userId} rollback lô ${batchId} (${result.rolledBackCount} dòng)`,
    );
    return result;
  }

  /**
   * Quyền theo nguồn, rồi tài khoản / sổ quỹ phải thuộc chi nhánh đang khóa.
   * `branchId` trong form multipart chưa được parse lúc guard chạy nên kiểm lại ở đây.
   */
  private async assert(
    caller: CashflowManagementCaller,
    target: CashflowImportTargetDto & { branchId?: string },
    action: ErpAction,
  ) {
    await this.access.assertSource(caller.userId, sourceOf(target), action);
    if (
      caller.strictBranchId &&
      target.branchId &&
      target.branchId !== caller.strictBranchId
    ) {
      throw new ForbiddenException(
        'Không được ghi dữ liệu cho chi nhánh khác.',
      );
    }
    await this.balances.assertOwnerInBranch(
      sourceOf(target),
      target.bankAccountId ?? target.cashBookId,
      caller.strictBranchId,
    );
  }
}
