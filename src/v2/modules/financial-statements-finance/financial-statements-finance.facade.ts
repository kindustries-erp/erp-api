import { BadRequestException, Injectable } from '@nestjs/common';

import { CompanyProfileManagementService } from '@/v2/modules/company-profile-management';
import { JournalEntryCommandService } from '@/v2/modules/journal-entries-finance/services/journal-entry-command.service';
import type { StatementScope } from './constants/financial-statement.types';
import type { CreateOpeningBalanceDto } from './dto/create-opening-balance.dto';
import type {
  QueryStatementYearDto,
  QueryTrialBalanceDto,
  StatementScopeQueryDto,
} from './dto/query-financial-statement.dto';
import { FinancialStatementsService } from './services/financial-statements.service';

/** Nhãn trong `extra_data.kind` của bút toán số dư đầu kỳ. */
export const OPENING_BALANCE_KIND = 'OPENING_BALANCE';

/** Ghép bộ lọc và chế độ kế toán mặc định (hồ sơ công ty) cho các báo cáo tài chính. */
@Injectable()
export class FinancialStatementsFinanceFacade {
  constructor(
    private readonly statements: FinancialStatementsService,
    private readonly company: CompanyProfileManagementService,
    private readonly journals: JournalEntryCommandService,
  ) {}

  /** Bút toán số dư đầu kỳ (chờ duyệt); báo cáo tính số dư đầu kỳ từ mọi bút toán trước ngày đầu kỳ. */
  async createOpeningBalance(
    dto: CreateOpeningBalanceDto,
    actorId: string | null,
  ) {
    const id = await this.journals.createManual(
      {
        entryDate: dto.entryDate,
        description: dto.description?.trim() || 'Số dư đầu kỳ',
        // Dòng chưa khai sổ thì vào Sổ tài chính (Y=1), để B01 mặc định (Y=1) thấy đủ số dư.
        lines: dto.lines.map((l) => ({
          ...l,
          invoiceFlag: l.invoiceFlag ?? 1,
        })),
        extraData: { kind: OPENING_BALANCE_KIND },
      },
      actorId,
    );
    return { id };
  }

  trialBalance(dto: QueryTrialBalanceDto, headerBranchId?: string) {
    if (dto.dateFrom > dto.dateTo) {
      throw new BadRequestException('Từ ngày phải trước hoặc bằng đến ngày.');
    }
    return this.statements.trialBalance(
      this.scope(dto, headerBranchId),
      dto.dateFrom.slice(0, 10),
      dto.dateTo.slice(0, 10),
    );
  }

  async b02(dto: QueryStatementYearDto, headerBranchId?: string) {
    const regime = dto.regime ?? (await this.company.getAccountingRegime());
    return this.statements.b02(
      this.scope(dto, headerBranchId),
      dto.year,
      regime,
    );
  }

  async b01(dto: QueryStatementYearDto, headerBranchId?: string) {
    const regime = dto.regime ?? (await this.company.getAccountingRegime());
    return this.statements.b01(
      this.scope(dto, headerBranchId),
      dto.year,
      regime,
    );
  }

  private scope(
    dto: StatementScopeQueryDto,
    headerBranchId?: string,
  ): StatementScope {
    return {
      branchId: dto.branchId ?? headerBranchId ?? null,
      book: dto.book ?? 'FINANCIAL',
      includePending: dto.includePending === true,
    };
  }
}
