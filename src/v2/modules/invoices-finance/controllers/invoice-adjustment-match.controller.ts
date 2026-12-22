import {
  Body,
  Controller,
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
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { toFlowMeta } from '@/v2/core/flows/base';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import {
  IDEMPOTENCY_KEY_HEADER,
  IdempotencyKey,
} from '@/v2/core/platform/flow-idempotency';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import {
  CancelAdjustmentMatchDto,
  MatchAdjustmentsDto,
  MatchInvoiceDto,
  MatchSuggestionDto,
  QueryMatchCandidatesDto,
  QueryMatchSuggestionsDto,
} from '../dto/invoice-adjustment-match.dto';
import { InvoiceAdjustmentMatchFlowService } from '../services/invoice-adjustment-match-flow.service';
import { InvoiceAdjustmentMatchQueryService } from '../services/invoice-adjustment-match-query.service';

const READ = { resource: ErpResource.INVOICES, action: ErpAction.READ };
const UPDATE = { resource: ErpResource.INVOICES, action: ErpAction.UPDATE };

interface RequestWithUser {
  user?: { sub?: string };
}

/**
 * Ghép hóa đơn điều chỉnh vào hóa đơn gốc. Phải đăng ký trước route `invoices/:id`.
 * Lệnh ghi trả `FlowResult`, bắt buộc header `Idempotency-Key`; lỗi là 400 `{ message, issues }`.
 */
@ApiTags('invoices')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/invoices/adjustment-matches')
export class InvoiceAdjustmentMatchController {
  constructor(
    private readonly queries: InvoiceAdjustmentMatchQueryService,
    private readonly flow: InvoiceAdjustmentMatchFlowService,
  ) {}

  @RequirePermissions(READ)
  @ApiOperation({
    summary: 'Hóa đơn điều chỉnh chưa ghép và hóa đơn gốc gợi ý',
  })
  @ApiOkResponse({ type: [MatchSuggestionDto] })
  @Get('suggestions')
  suggestions(@Query() query: QueryMatchSuggestionsDto) {
    return this.queries.suggestions(query);
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Tìm hóa đơn gốc cho một hóa đơn điều chỉnh' })
  @ApiOkResponse({ type: [MatchInvoiceDto] })
  @Get('candidates')
  candidates(@Query() query: QueryMatchCandidatesDto) {
    return this.queries.candidates(query);
  }

  @RequirePermissions(UPDATE)
  @ApiOperation({
    summary: 'Ghép cả lô; `dryRun` để xem trước số dư và lỗi',
  })
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @AuditLog({ actionType: 'INVOICE_ADJUSTMENT_MATCH', entityType: 'INVOICE' })
  @Post()
  match(
    @Body() dto: MatchAdjustmentsDto,
    @IdempotencyKey() key: string,
    @Req() req: RequestWithUser,
  ) {
    return this.flow.match(dto.pairs, toFlowMeta(dto, key, req.user?.sub));
  }

  @RequirePermissions(UPDATE)
  @ApiOperation({ summary: 'Bỏ một lần ghép, bắt buộc có lý do' })
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @AuditLog({ actionType: 'INVOICE_ADJUSTMENT_UNMATCH', entityType: 'INVOICE' })
  @Post(':id/cancel')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelAdjustmentMatchDto,
    @IdempotencyKey() key: string,
    @Req() req: RequestWithUser,
  ) {
    return this.flow.cancel(
      id,
      dto.reason,
      toFlowMeta(dto, key, req.user?.sub),
    );
  }
}
