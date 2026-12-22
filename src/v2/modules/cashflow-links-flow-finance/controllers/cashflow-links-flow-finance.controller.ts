import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { RequireAnyPermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { FlowCommandDto, toFlowMeta } from '@/v2/core/flows/base';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import {
  IDEMPOTENCY_KEY_HEADER,
  IdempotencyKey,
} from '@/v2/core/platform/flow-idempotency';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import {
  CashflowLinksFlowFinanceFacade,
  type CashflowLinksCaller,
} from '../cashflow-links-flow-finance.facade';
import {
  LinkInvoicesToVoucherDto,
  LinkVouchersToInvoiceDto,
  QueryInvoiceSuggestionsDto,
} from '../dto/cashflow-links-flow-finance.dto';

interface RequestWithUser {
  user?: { sub?: string };
}

/** Một trong hai quyền theo hành động; facade kiểm tiếp theo nguồn thật của dòng tiền. */
const any = (action: ErpAction) => [
  { resource: ErpResource.BANK_STATEMENTS, action },
  { resource: ErpResource.CASH_STATEMENTS, action },
];

/**
 * Liên kết dòng tiền V2 (sao kê/sổ quỹ) ↔ hóa đơn, CHỈ để tra cứu: không cấn trừ, không trừ công nợ,
 * không sinh bút toán. Cấn trừ vẫn làm ở luồng công nợ hiện có.
 * Lệnh ghi trả `FlowResult`, bắt buộc header `Idempotency-Key`; lỗi là 400 `{ message, issues }`.
 */
@ApiTags('cashflow-links-flow-finance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cashflow-links-flow-finance')
export class CashflowLinksFlowFinanceController {
  constructor(private readonly facade: CashflowLinksFlowFinanceFacade) {}

  private caller(
    req: RequestWithUser,
    branchId: string | undefined,
  ): CashflowLinksCaller {
    return { userId: req.user?.sub ?? '', branchId };
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Gợi ý hóa đơn có thể liên quan tới dòng tiền' })
  @Get('vouchers/:voucherId/invoice-suggestions')
  suggest(
    @Param('voucherId', ParseUUIDPipe) voucherId: string,
    @Query() query: QueryInvoiceSuggestionsDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.suggest(
      this.caller(req, branchId),
      voucherId,
      query.limit,
      query.search,
    );
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Liên kết một dòng tiền với nhiều hóa đơn' })
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @AuditLog({ actionType: 'INVOICE_LINK' })
  @Post('vouchers/:voucherId/invoice-links')
  linkInvoices(
    @Param('voucherId', ParseUUIDPipe) voucherId: string,
    @Body() dto: LinkInvoicesToVoucherDto,
    @IdempotencyKey() key: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.linkInvoicesToVoucher(
      this.caller(req, branchId),
      voucherId,
      dto,
      toFlowMeta(dto, key, req.user?.sub),
    );
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Gỡ liên kết dòng tiền ↔ hóa đơn (xóa mềm)' })
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @AuditLog({ actionType: 'INVOICE_UNLINK' })
  @Delete('vouchers/:voucherId/invoice-links/:invoiceId')
  unlink(
    @Param('voucherId', ParseUUIDPipe) voucherId: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Body() dto: FlowCommandDto,
    @IdempotencyKey() key: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.unlink(
      this.caller(req, branchId),
      voucherId,
      invoiceId,
      toFlowMeta(dto, key, req.user?.sub),
    );
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Dòng tiền đang liên kết tra cứu với hóa đơn' })
  @Get('invoices/:invoiceId/voucher-links')
  invoiceLinks(
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.invoiceLinks(this.caller(req, branchId), invoiceId);
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Dòng tiền có thể liên kết với hóa đơn' })
  @Get('invoices/:invoiceId/voucher-suggestions')
  voucherSuggestions(
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Query() query: QueryInvoiceSuggestionsDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.voucherSuggestions(
      this.caller(req, branchId),
      invoiceId,
      query.limit,
      query.search,
    );
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Liên kết một hóa đơn với nhiều dòng tiền' })
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @AuditLog({ actionType: 'INVOICE_LINK' })
  @Post('invoices/:invoiceId/voucher-links')
  linkVouchers(
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Body() dto: LinkVouchersToInvoiceDto,
    @IdempotencyKey() key: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.linkVouchersToInvoice(
      this.caller(req, branchId),
      invoiceId,
      dto,
      toFlowMeta(dto, key, req.user?.sub),
    );
  }
}
