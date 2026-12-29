import {
  BadRequestException,
  Controller,
  Get,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import {
  InvoicePartnerDebtResponseDto,
  QueryInvoicePartnerDebtDto,
} from '../dto/invoice-partner-debt.dto';
import { InvoicePartnerDebtService } from '../services/invoice-partner-debt.service';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';

/** Phân tích công nợ theo đối tác (chỉ đọc). Phải đăng ký trước route `invoices/:id`. */
@ApiTags('invoices')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped()
@Controller('api/v2/invoices/partner-debt-analytics')
export class InvoicePartnerDebtController {
  constructor(private readonly debts: InvoicePartnerDebtService) {}

  @RequirePermissions({
    resource: ErpResource.INVOICES,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Tuổi nợ và biến động công nợ của một đối tác' })
  @ApiOkResponse({ type: InvoicePartnerDebtResponseDto })
  @Get()
  analyze(
    @Query() query: QueryInvoicePartnerDebtDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    if (!query.partner_tax_code?.trim())
      throw new BadRequestException('Thiếu mã số thuế đối tác.');
    return this.debts.analyze(query, branchId);
  }
}
