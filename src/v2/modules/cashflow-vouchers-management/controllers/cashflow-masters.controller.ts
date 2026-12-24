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

import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import { QueryCashflowMasterDto } from '../dto/cashflow-master-query.dto';
import {
  CreateBankAccountDto,
  CreateCashBookDto,
  UpdateBankAccountDto,
  UpdateCashBookDto,
} from '../entities/finance-masters';
import { CashflowMasterService } from '../services/cashflow-master.service';

const BANK = (action: ErpAction) => ({
  resource: ErpResource.BANK_STATEMENTS,
  action,
});
const CASH = (action: ErpAction) => ({
  resource: ErpResource.CASH_STATEMENTS,
  action,
});

/**
 * Danh mục tài khoản NH và sổ quỹ của dòng tiền v2, kèm số dư theo kỳ tính từ dòng tiền v2.
 * Khai báo trong module trước controller đọc để `bank-accounts` / `cash-books` không rơi vào `GET :id`.
 */
@ApiTags('cashflow-vouchers-management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cashflow-vouchers-management')
export class CashflowMastersController {
  constructor(private readonly masters: CashflowMasterService) {}

  @RequirePermissions(BANK(ErpAction.READ))
  @ApiOperation({ summary: 'Tài khoản NH kèm số dư theo kỳ' })
  @BranchScoped({ queryParam: 'branchId' })
  @Get('bank-accounts')
  listBankAccounts(
    @Query() q: QueryCashflowMasterDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.masters.list('BANK', {
      ...q,
      branchId: q.branchId ?? branchId,
    });
  }

  @RequirePermissions(BANK(ErpAction.CREATE))
  @Post('bank-accounts')
  createBankAccount(@Body() dto: CreateBankAccountDto) {
    return this.masters.create('BANK', dto);
  }

  @RequirePermissions(BANK(ErpAction.UPDATE))
  @Patch('bank-accounts/:id')
  updateBankAccount(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBankAccountDto,
  ) {
    return this.masters.update('BANK', id, dto);
  }

  @RequirePermissions(BANK(ErpAction.DELETE))
  @Delete('bank-accounts/:id')
  removeBankAccount(@Param('id', ParseUUIDPipe) id: string) {
    return this.masters.remove('BANK', id);
  }

  @RequirePermissions(CASH(ErpAction.READ))
  @ApiOperation({ summary: 'Sổ quỹ kèm số dư theo kỳ' })
  @BranchScoped({ queryParam: 'branchId' })
  @Get('cash-books')
  listCashBooks(
    @Query() q: QueryCashflowMasterDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.masters.list('CASH', {
      ...q,
      branchId: q.branchId ?? branchId,
    });
  }

  @RequirePermissions(CASH(ErpAction.CREATE))
  @Post('cash-books')
  createCashBook(@Body() dto: CreateCashBookDto) {
    return this.masters.create('CASH', dto);
  }

  @RequirePermissions(CASH(ErpAction.UPDATE))
  @Patch('cash-books/:id')
  updateCashBook(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCashBookDto,
  ) {
    return this.masters.update('CASH', id, dto);
  }

  @RequirePermissions(CASH(ErpAction.DELETE))
  @Delete('cash-books/:id')
  removeCashBook(@Param('id', ParseUUIDPipe) id: string) {
    return this.masters.remove('CASH', id);
  }
}
