import { Injectable } from '@nestjs/common';

import type { TraceabilityGraphDto } from '@/common/dto/document-traceability.dto';
import { CompanyProfileManagementService } from '@/v2/modules/company-profile-management';
import type { TableOptionsPage } from '@/common/utils/table-query';
import { FinanceGraphService } from '@/v2/modules/document-graph-finance/services/finance-graph.service';
import type { CashflowManagementDetail } from './dto/cashflow-management-response.dto';
import type {
  ExportCashflowManagementDto,
  QueryCashflowManagementDto,
} from './dto/query-cashflow-management.dto';
import type { QueryCashflowB03Dto } from './dto/cashflow-b03-report.dto';
import { CashflowAnalyticsService } from './services/cashflow-analytics.service';
import {
  type B03Report,
  CashflowB03ReportService,
} from './services/cashflow-b03-report.service';
import { CashflowManagementDetailService } from './services/cashflow-management-detail.service';
import { CashflowManagementExportService } from './services/cashflow-management-export.service';
import {
  CashflowManagementQueryService,
  type CashflowManagementListQuery,
} from './services/cashflow-management-query.service';
import { CashflowPurposeAccountService } from './services/cashflow-purpose-account.service';
import { CashflowSourceAccessService } from './services/cashflow-source-access.service';
import { CashflowSuggestionService } from './services/cashflow-suggestion.service';

/** Ngữ cảnh gọi: user (để giới hạn nguồn theo quyền) và chi nhánh từ header. */
export interface CashflowManagementCaller {
  userId: string;
  branchId?: string;
  /** Chi nhánh phải lọc chặt (quyền giới hạn hoặc trang đang khóa chi nhánh). */
  strictBranchId?: string;
}

/**
 * Facade đọc dòng tiền v2 (sao kê NH + sổ quỹ). Mọi lệnh đọc đi qua đây để luôn áp
 * phạm vi chi nhánh và giới hạn nguồn BANK/CASH theo quyền.
 */
@Injectable()
export class CashflowVouchersManagementFacade {
  constructor(
    private readonly query: CashflowManagementQueryService,
    private readonly detail: CashflowManagementDetailService,
    private readonly analytics: CashflowAnalyticsService,
    private readonly access: CashflowSourceAccessService,
    private readonly exporter: CashflowManagementExportService,
    private readonly suggestion: CashflowSuggestionService,
    private readonly graphs: FinanceGraphService,
    private readonly b03: CashflowB03ReportService,
    private readonly company: CompanyProfileManagementService,
    private readonly purposes: CashflowPurposeAccountService,
  ) {}

  private async scope(
    caller: CashflowManagementCaller,
    dto: QueryCashflowManagementDto,
  ): Promise<CashflowManagementListQuery> {
    const sourceType = await this.access.resolveSourceType(
      caller.userId,
      dto.sourceType,
    );
    return { ...dto, branchId: caller.branchId, sourceType };
  }

  async list(
    caller: CashflowManagementCaller,
    dto: QueryCashflowManagementDto,
  ) {
    const page = await this.query.findPage(await this.scope(caller, dto));
    return { ...page, items: await this.suggestion.attach(page.items) };
  }

  async columnOptions(
    caller: CashflowManagementCaller,
    column: string,
    options: { search?: string; page?: string; pageSize?: string },
    dto: QueryCashflowManagementDto,
  ): Promise<TableOptionsPage> {
    return this.query.findColumnOptions(
      column,
      options,
      await this.scope(caller, dto),
    );
  }

  purposeAccounts() {
    return this.purposes.list();
  }

  async tabStats(
    caller: CashflowManagementCaller,
    dto: QueryCashflowManagementDto,
  ) {
    return this.analytics.getTabStats(await this.scope(caller, dto));
  }

  async dashboardStats(
    caller: CashflowManagementCaller,
    dto: QueryCashflowManagementDto,
  ) {
    return this.analytics.getDashboardStats(await this.scope(caller, dto));
  }

  async partnerStats(
    caller: CashflowManagementCaller,
    dto: QueryCashflowManagementDto,
  ) {
    return this.analytics.getPartnerStats(await this.scope(caller, dto));
  }

  /** Báo cáo B03 theo tháng; nguồn BANK/CASH thu hẹp theo quyền như danh sách. */
  async b03Report(
    caller: CashflowManagementCaller,
    dto: QueryCashflowB03Dto,
  ): Promise<B03Report> {
    const sourceType = await this.access.resolveSourceType(caller.userId);
    return this.b03.report({
      year: dto.year,
      branchId: dto.branchId ?? caller.branchId ?? null,
      sourceType: sourceType ?? null,
      regime: dto.regime ?? (await this.company.getAccountingRegime()),
    });
  }

  async findOne(
    caller: CashflowManagementCaller,
    id: string,
  ): Promise<CashflowManagementDetail> {
    const item = await this.detail.findOne(caller.branchId, id);
    await this.access.assertSource(caller.userId, item.sourceType);
    const [suggested] = await this.suggestion.attach([item]);
    return suggested;
  }

  /** Sơ đồ chứng từ liên kết; cùng điều kiện xem với chi tiết vì lõi sơ đồ không kiểm chứng từ gốc. */
  async traceabilityGraph(
    caller: CashflowManagementCaller,
    id: string,
  ): Promise<TraceabilityGraphDto> {
    const item = await this.detail.findOne(caller.branchId, id);
    await this.access.assertSource(caller.userId, item.sourceType);
    return this.graphs.build('BANK_TXN', item.id, caller.userId);
  }

  /** Xuất Excel nền theo đúng bộ lọc danh sách (đã áp chi nhánh + nguồn theo quyền). */
  async startExport(
    caller: CashflowManagementCaller,
    dto: ExportCashflowManagementDto,
  ) {
    const { selected_columns, ...filters } = dto;
    return this.exporter.start(
      caller.userId,
      await this.scope(caller, filters),
      selected_columns,
    );
  }

  exportHistory(
    caller: CashflowManagementCaller,
    page?: number,
    pageSize?: number,
  ) {
    return this.exporter.history(caller.userId, page, pageSize);
  }

  exportFile(caller: CashflowManagementCaller, jobId: string) {
    return this.exporter.file(jobId, caller.userId);
  }

  exportProgress(caller: CashflowManagementCaller) {
    return this.exporter.progress(caller.userId);
  }
}
