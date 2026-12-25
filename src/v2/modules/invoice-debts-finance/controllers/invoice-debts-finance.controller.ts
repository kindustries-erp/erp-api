import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequireAnyPermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import {
  InvoiceDebtListResponseDto,
  LedgerDebtLinesResponseDto,
} from '../dto/invoice-debts-response.dto';
import {
  InvoiceDebtColumnOptionsDto,
  QueryInvoiceDebtsDto,
  QueryLedgerDebtLinesDto,
} from '../dto/query-invoice-debts.dto';
import {
  PendingInvoiceBalanceListDto,
  QueryPendingInvoiceBalancesDto,
} from '../dto/pending-invoice-balance.dto';
import { InvoiceDebtsQueryService } from '../services/invoice-debts-query.service';
import { PendingInvoiceBalanceService } from '../services/pending-invoice-balance.service';

const READ = [
  { resource: ErpResource.INVOICE_DEBTS, action: ErpAction.READ },
  { resource: ErpResource.INVOICES, action: ErpAction.READ },
] as const;

/**
 * Công nợ theo đối tác tính từ hóa đơn V2. Chỉ đọc. Đã rà lọc chi nhánh: service lọc theo chi nhánh
 * đang khóa (`x-erp-branch-id`), guard ép header này cho người có quyền bị giới hạn chi nhánh.
 */
@ApiTags('invoice-debts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped()
@Controller('api/v2/invoice-debts-finance')
export class InvoiceDebtsFinanceController {
  constructor(
    private readonly debts: InvoiceDebtsQueryService,
    private readonly pendingInvoices: PendingInvoiceBalanceService,
  ) {}

  @RequireAnyPermissions(...READ)
  @ApiOperation({
    summary:
      'Số dư chờ hóa đơn (335 bên mua, 3387 bên bán) theo đối tượng và chi nhánh',
  })
  @ApiOkResponse({ type: PendingInvoiceBalanceListDto })
  @Get('pending-invoices')
  pendingInvoiceBalances(
    @Query() query: QueryPendingInvoiceBalancesDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.pendingInvoices.list(query, branchId);
  }

  @RequireAnyPermissions(...READ)
  @ApiOperation({
    summary: 'Tổng hợp công nợ phải thu hoặc phải trả theo đối tác',
  })
  @ApiOkResponse({ type: InvoiceDebtListResponseDto })
  @Get()
  list(
    @Query() query: QueryInvoiceDebtsDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.debts.list(query, branchId);
  }

  @RequireAnyPermissions(...READ)
  @ApiOperation({ summary: 'Gợi ý cho ô lọc cột Tên đối tác hoặc MST' })
  @Get('column-options')
  columnOptions(
    @Query() query: InvoiceDebtColumnOptionsDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.debts.columnOptions(query, branchId);
  }

  @RequireAnyPermissions(...READ)
  @ApiOperation({
    summary:
      'Sổ chi tiết 131/331 của một đối tác (bút toán chờ duyệt và đã duyệt)',
  })
  @ApiOkResponse({ type: LedgerDebtLinesResponseDto })
  @Get('ledger-lines')
  ledgerLines(
    @Query() query: QueryLedgerDebtLinesDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.debts.ledgerLines(query, branchId);
  }
}
