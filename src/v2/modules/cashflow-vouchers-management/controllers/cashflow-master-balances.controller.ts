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
import { ErpAction, ErpResource } from '@/v2/core/rbac-core';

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
} from '../legacy/legacy-cashflow-masters';
import { CashflowMasterBalanceService } from '../services/cashflow-master-balance.service';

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
@Controller('api/v2/cashflow-vouchers-management')
export class CashflowMasterBalancesController {
  constructor(private readonly balances: CashflowMasterBalanceService) {}

  @RequirePermissions(BANK(ErpAction.READ))
  @ApiOperation({ summary: 'Số dư đầu kỳ của tài khoản NH' })
  @Get('bank-account-balances')
  listBankBalances(@Query() q: QueryBankAccountBalancesDto) {
    return this.balances.listBalances('BANK', q.bankAccountId);
  }

  @RequirePermissions(BANK(ErpAction.CREATE))
  @Post('bank-account-balances')
  createBankBalance(@Body() dto: CreateBankAccountBalanceDto) {
    return this.balances.createBalance('BANK', dto);
  }

  @RequirePermissions(BANK(ErpAction.UPDATE))
  @Patch('bank-account-balances/:id')
  updateBankBalance(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBankAccountBalanceDto,
  ) {
    return this.balances.updateBalance('BANK', id, dto);
  }

  @RequirePermissions(BANK(ErpAction.DELETE))
  @Delete('bank-account-balances/:id')
  removeBankBalance(@Param('id', ParseUUIDPipe) id: string) {
    return this.balances.removeBalance('BANK', id);
  }

  @RequirePermissions(CASH(ErpAction.READ))
  @ApiOperation({ summary: 'Số dư đầu kỳ của sổ quỹ' })
  @Get('cash-book-balances')
  listCashBalances(@Query() q: QueryCashBookBalancesDto) {
    return this.balances.listBalances('CASH', q.cashBookId);
  }

  @RequirePermissions(CASH(ErpAction.CREATE))
  @Post('cash-book-balances')
  createCashBalance(@Body() dto: CreateCashBookBalanceDto) {
    return this.balances.createBalance('CASH', dto);
  }

  @RequirePermissions(CASH(ErpAction.UPDATE))
  @Patch('cash-book-balances/:id')
  updateCashBalance(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCashBookBalanceDto,
  ) {
    return this.balances.updateBalance('CASH', id, dto);
  }

  @RequirePermissions(CASH(ErpAction.DELETE))
  @Delete('cash-book-balances/:id')
  removeCashBalance(@Param('id', ParseUUIDPipe) id: string) {
    return this.balances.removeBalance('CASH', id);
  }

  @RequireAnyPermissions(...ANY(ErpAction.READ))
  @ApiOperation({ summary: 'File sao kê đính kèm (phân trang)' })
  @Get('statement-files')
  listStatementFiles(@Query() q: QueryStatementFilesDto) {
    return this.balances.listStatementFiles(q);
  }

  @RequireAnyPermissions(...ANY(ErpAction.CREATE))
  @Post('statement-files')
  createStatementFile(@Body() dto: CreateBankStatementFileDto) {
    return this.balances.createStatementFile(dto);
  }

  @RequireAnyPermissions(...ANY(ErpAction.DELETE))
  @Delete('statement-files/:id')
  removeStatementFile(@Param('id', ParseUUIDPipe) id: string) {
    return this.balances.removeStatementFile(id);
  }
}
