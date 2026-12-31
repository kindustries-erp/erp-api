import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import {
  RequireAnyPermissions,
  RequirePermissions,
} from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { GarageCustomerQueryService } from '@/v2/modules/customers-garage/services/garage-customer-query.service';
import { QueryCaseProgressDto } from '../dto/case-progress.dto';
import {
  CaseCustomerSuggestDto,
  CasePlateSuggestDto,
} from '../dto/case-plate-suggest.dto';
import { QueryCasesGarageDto } from '../dto/query-cases-garage.dto';
import { CaseColumnOptionsService } from '../services/case-column-options.service';
import { CaseCustomerQueryService } from '../services/case-customer-query.service';
import { CaseDetailQueryService } from '../services/case-detail-query.service';
import { CaseProgressQueryService } from '../services/case-progress-query.service';
import { CaseSource } from '../entities/case-garage.enums';
import { CaseListQueryService } from '../services/case-list-query.service';
import { CasePlateSuggestService } from '../services/case-plate-suggest.service';
import { CaseServicesQueryService } from '../services/case-services-query.service';
import { GrossProfitReportService } from '../services/gross-profit-report.service';

const GARAGE_READ = { resource: ErpResource.GARAGE, action: ErpAction.READ };

/** `caseSource` của query string thô; giá trị lạ bỏ qua (gợi ý mọi phiếu). */
const toCaseSource = (value?: string): CaseSource | undefined =>
  (Object.values(CaseSource) as string[]).includes(value ?? '')
    ? (value as CaseSource)
    : undefined;

/** Tham số bảng chuẩn của danh sách vụ việc (không gồm chi nhánh). */
const toListFilter = (q: QueryCasesGarageDto) => ({
  page: q.page,
  pageSize: q.pageSize,
  search: q.search,
  from: q.date_from,
  to: q.date_to,
  origin: q.origin,
  caseSource: q.caseSource,
  column_filters: q.column_filters,
  column_search: q.column_search,
  column_operators: q.column_operators,
  date_ranges: q.date_ranges,
  sort: q.sort,
  summaryKeys: q.summary_keys,
});

/**
 * Vụ việc Kgara v2 (chỉ đọc). Route cố định khai báo trước `:id` để không bị `:id` nuốt.
 * Response list: `{ items, pagination, summaries }`.
 */
@ApiTags('cases-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cases-garage')
export class CasesGarageController {
  constructor(
    private readonly list: CaseListQueryService,
    private readonly options: CaseColumnOptionsService,
    private readonly detail: CaseDetailQueryService,
    private readonly services: CaseServicesQueryService,
    private readonly grossProfit: GrossProfitReportService,
    private readonly progress: CaseProgressQueryService,
    private readonly customer: CaseCustomerQueryService,
    private readonly garageCustomers: GarageCustomerQueryService,
    private readonly plates: CasePlateSuggestService,
  ) {}

  @RequirePermissions(GARAGE_READ)
  @ApiOperation({ summary: 'Danh sách vụ việc' })
  @Get()
  listCases(
    @Query() q: QueryCasesGarageDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.list.findPage({ branchId, ...toListFilter(q) });
  }

  @RequirePermissions(GARAGE_READ)
  @ApiOperation({ summary: 'Bảng theo dõi tiến độ xe (mặc định xe đang sửa)' })
  @Get('progress')
  progressBoard(
    @Query() q: QueryCaseProgressDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.progress.findPage(branchId, q);
  }

  @RequirePermissions(GARAGE_READ)
  @ApiOperation({ summary: 'Gợi ý giá trị cột của danh sách vụ việc' })
  @Get('column-options')
  columnOptions(
    @Query('column') column: string,
    @CurrentBranchId() branchId: string | undefined,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('filters') filters?: string,
    @Query('caseSource') caseSource?: string,
    @Query('tableSearch') tableSearch?: string,
  ) {
    return this.options.findOptions(branchId, column, {
      search,
      tableSearch,
      page: Number(page) || undefined,
      pageSize: Number(pageSize) || undefined,
      filters,
      caseSource: toCaseSource(caseSource),
    });
  }

  @RequirePermissions(GARAGE_READ)
  @ApiOperation({ summary: 'Hạng mục dịch vụ và phụ tùng của vụ việc' })
  @Get('services')
  listServices(
    @Query() q: QueryCasesGarageDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.services.findPage({
      branchId,
      page: q.page,
      pageSize: q.pageSize,
      search: q.search,
      from: q.date_from,
      to: q.date_to,
      serviceType: q.serviceType,
      origin: q.origin,
      column_filters: q.column_filters,
      column_search: q.column_search,
      column_operators: q.column_operators,
      date_ranges: q.date_ranges,
      sort: q.sort,
      summaryKeys: q.summary_keys,
    });
  }

  @RequirePermissions(GARAGE_READ)
  @ApiOperation({ summary: 'Báo cáo lợi nhuận gộp theo vụ việc' })
  @Get('gross-profit-report')
  grossProfitReport(
    @Query() q: QueryCasesGarageDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.grossProfit.getReport({
      branchId,
      from: q.date_from,
      to: q.date_to,
      page: q.page,
      pageSize: q.pageSize,
    });
  }

  @RequirePermissions(GARAGE_READ)
  @ApiOperation({
    summary: 'Gợi ý biển số đã từng làm (mỗi biển kèm phiếu gần nhất)',
  })
  @Get('plate-suggest')
  plateSuggest(
    @Query() q: CasePlateSuggestDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.plates.suggest(branchId, q.q, q.limit);
  }

  @RequirePermissions(GARAGE_READ)
  @ApiOperation({
    summary:
      'Gợi ý khách đã từng sửa chữa theo tên (mỗi xe một phiếu gần nhất)',
  })
  @Get('customer-suggest')
  customerSuggest(
    @Query() q: CaseCustomerSuggestDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.plates.suggestByCustomer(branchId, q.q, q.limit);
  }

  @RequirePermissions(GARAGE_READ)
  @ApiOperation({ summary: 'Chi tiết vụ việc theo mã chứng từ' })
  @Get('by-code/:code')
  byCode(
    @Param('code') code: string,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.detail.findByCode(branchId, code);
  }

  @RequirePermissions(GARAGE_READ)
  @ApiOperation({
    summary: 'Phiếu cùng khách hàng và tổng công nợ của khách theo vụ việc',
  })
  @Get(':id/customer-cases')
  customerCases(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() q: QueryCasesGarageDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.customer.findByCase(branchId, id, toListFilter(q));
  }

  @RequireAnyPermissions(GARAGE_READ, {
    resource: ErpResource.GARAGE_CUSTOMERS,
    action: ErpAction.READ,
  })
  @ApiOperation({
    summary: 'Phiếu dịch vụ và công nợ của một khách garage (mọi chi nhánh)',
  })
  @Get('by-garage-customer/:customerId')
  async garageCustomerCases(
    @Param('customerId', new ParseUUIDPipe()) customerId: string,
    @Query() q: QueryCasesGarageDto,
  ) {
    const customer = await this.garageCustomers.findOne(customerId);
    return this.customer.findByGarageCustomer(customer, toListFilter(q));
  }

  @RequirePermissions(GARAGE_READ)
  @ApiOperation({ summary: 'Chi tiết vụ việc theo id' })
  @Get(':id')
  byId(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.detail.findById(branchId, id);
  }
}
