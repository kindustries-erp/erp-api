import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import {
  RequireAnyPermissions,
  RequirePermissions,
} from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import {
  QueryBankAccountBalancesDto,
  QueryCashBookBalancesDto,
  QueryStatementFilesDto,
} from '../dto/cashflow-master-query.dto';
import {
  CreateBankAccountBalanceDto,
  CreateBankStatementFileDto,
  CreateCashBookBalanceDto,
  UpdateBankAccountBalanceDto,
  UpdateCashBookBalanceDto,
} from '../entities/finance-masters';
import { CashflowMasterBalanceService } from '../services/cashflow-master-balance.service';

import {
  BranchScoped,
  StrictBranchId,
} from '@/auth/decorators/branch-scoped.decorator';
const BANK = (action: ErpAction) => ({
  resource: ErpResource.BANK_STATEMENTS,
  action,
});
const CASH = (action: ErpAction) => ({
  resource: ErpResource.CASH_STATEMENTS,
  action,
});
const ANY = (action: ErpAction) => [BANK(action), CASH(action)];

/** Số dư đầu kỳ (tài khoản NH / sổ quỹ) và file sao kê đính kèm của dòng tiền v2. */
@ApiTags('cashflow-vouchers-management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped()
@Controller('api/v2/cashflow-vouchers-management')
export class CashflowMasterBalancesController {
  constructor(private readonly balances: CashflowMasterBalanceService) {}

  @RequirePermissions(BANK(ErpAction.READ))
  @ApiOperation({ summary: 'Số dư đầu kỳ của tài khoản NH' })
  @Get('bank-account-balances')
  async listBankBalances(
    @Query() q: QueryBankAccountBalancesDto,
    @StrictBranchId() scope: string | undefined,
  ) {
    await this.balances.assertOwnerInBranch('BANK', q.bankAccountId, scope);
    return this.balances.listBalances('BANK', q.bankAccountId);
  }

  @RequirePermissions(BANK(ErpAction.CREATE))
  @Post('bank-account-balances')
  async createBankBalance(
    @Body() dto: CreateBankAccountBalanceDto,
    @StrictBranchId() scope: string | undefined,
  ) {
    await this.balances.assertOwnerInBranch('BANK', dto.bankAccountId, scope);
    return this.balances.createBalance('BANK', dto);
  }

  @RequirePermissions(BANK(ErpAction.UPDATE))
  @Patch('bank-account-balances/:id')
  async updateBankBalance(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBankAccountBalanceDto,
    @StrictBranchId() scope: string | undefined,
  ) {
    await this.balances.assertBalanceInBranch('BANK', id, scope);
    return this.balances.updateBalance('BANK', id, dto);
  }

  @RequirePermissions(BANK(ErpAction.DELETE))
  @Delete('bank-account-balances/:id')
  async removeBankBalance(
    @Param('id', ParseUUIDPipe) id: string,
    @StrictBranchId() scope: string | undefined,
  ) {
    await this.balances.assertBalanceInBranch('BANK', id, scope);
    return this.balances.removeBalance('BANK', id);
  }

  @RequirePermissions(CASH(ErpAction.READ))
  @ApiOperation({ summary: 'Số dư đầu kỳ của sổ quỹ' })
  @Get('cash-book-balances')
  async listCashBalances(
    @Query() q: QueryCashBookBalancesDto,
    @StrictBranchId() scope: string | undefined,
  ) {
    await this.balances.assertOwnerInBranch('CASH', q.cashBookId, scope);
    return this.balances.listBalances('CASH', q.cashBookId);
  }

  @RequirePermissions(CASH(ErpAction.CREATE))
  @Post('cash-book-balances')
  async createCashBalance(
    @Body() dto: CreateCashBookBalanceDto,
    @StrictBranchId() scope: string | undefined,
  ) {
    await this.balances.assertOwnerInBranch('CASH', dto.cashBookId, scope);
    return this.balances.createBalance('CASH', dto);
  }

  @RequirePermissions(CASH(ErpAction.UPDATE))
  @Patch('cash-book-balances/:id')
  async updateCashBalance(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCashBookBalanceDto,
    @StrictBranchId() scope: string | undefined,
  ) {
    await this.balances.assertBalanceInBranch('CASH', id, scope);
    return this.balances.updateBalance('CASH', id, dto);
  }

  @RequirePermissions(CASH(ErpAction.DELETE))
  @Delete('cash-book-balances/:id')
  async removeCashBalance(
    @Param('id', ParseUUIDPipe) id: string,
    @StrictBranchId() scope: string | undefined,
  ) {
    await this.balances.assertBalanceInBranch('CASH', id, scope);
    return this.balances.removeBalance('CASH', id);
  }

  @RequireAnyPermissions(...ANY(ErpAction.READ))
  @ApiOperation({ summary: 'File sao kê đính kèm (phân trang)' })
  @BranchScoped({ queryParam: 'branchId' })
  @Get('statement-files')
  listStatementFiles(@Query() q: QueryStatementFilesDto) {
    return this.balances.listStatementFiles(q);
  }

  @RequireAnyPermissions(...ANY(ErpAction.CREATE))
  @Post('statement-files')
  async createStatementFile(
    @Body() dto: CreateBankStatementFileDto,
    @StrictBranchId() scope: string | undefined,
  ) {
    await this.balances.assertOwnerInBranch(
      dto.bankAccountId ? 'BANK' : 'CASH',
      dto.bankAccountId ?? dto.cashBookId,
      scope,
    );
    return this.balances.createStatementFile(dto);
  }

  @RequireAnyPermissions(...ANY(ErpAction.DELETE))
  @BranchScoped({ record: { table: 'finance_statement_files' } })
  @Delete('statement-files/:id')
  removeStatementFile(@Param('id', ParseUUIDPipe) id: string) {
    return this.balances.removeStatementFile(id);
  }
}
