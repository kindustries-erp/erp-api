import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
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
import {
  IDEMPOTENCY_KEY_HEADER,
  IdempotencyKey,
} from '@/v2/core/platform/flow-idempotency';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  CreateReceiptInvoiceMatchesDto,
  MatchedReceiptListDto,
  PendingReceiptLineListDto,
  QueryPendingReceiptLinesDto,
  QueryReceiptInvoiceCandidatesDto,
  ReceiptInvoiceCandidatesDto,
  ReceiptNoInvoiceDto,
} from '../dto/goods-receipt-invoice.dto';
import { GoodsReceiptInvoicesGarageService } from '../goods-receipt-invoices-garage.service';

interface RequestWithUser {
  user?: { sub?: string };
}

const READ = {
  resource: ErpResource.GARAGE_GOODS_RECEIPTS,
  action: ErpAction.READ,
};
const UPDATE = {
  resource: ErpResource.GARAGE_INVOICE_STOCK,
  action: ErpAction.UPDATE,
};
const actorOf = (req: RequestWithUser) => req.user?.sub ?? null;

/** Hóa đơn của phiếu nhập kho Garage: danh sách chờ, khớp với dòng hóa đơn, chốt không có hóa đơn. */
@ApiTags('goods-receipt-invoices-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/goods-receipt-invoices-garage')
export class GoodsReceiptInvoiceController {
  constructor(private readonly service: GoodsReceiptInvoicesGarageService) {}

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Dòng phiếu nhập đang chờ hóa đơn' })
  @ApiOkResponse({ type: PendingReceiptLineListDto })
  @Get('pending')
  pending(@Query() query: QueryPendingReceiptLinesDto) {
    return this.service.pending(query);
  }

  @RequirePermissions(READ)
  @ApiOperation({
    summary: 'Gợi ý khớp cho một dòng hóa đơn hoặc một dòng phiếu nhập',
  })
  @ApiOkResponse({ type: ReceiptInvoiceCandidatesDto })
  @Get('candidates')
  candidates(@Query() query: QueryReceiptInvoiceCandidatesDto) {
    return this.service.candidates(query);
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Dòng phiếu nhập đã khớp với một dòng hóa đơn' })
  @ApiOkResponse({ type: MatchedReceiptListDto })
  @Get('matches/by-invoice-item/:invoiceItemId')
  matchesOfInvoiceItem(
    @Param('invoiceItemId', ParseUUIDPipe) invoiceItemId: string,
  ) {
    return this.service.matchesOfInvoiceItem(invoiceItemId);
  }

  @RequirePermissions(UPDATE)
  @ApiOperation({ summary: 'Khớp dòng hóa đơn với dòng phiếu nhập' })
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @HttpCode(200)
  @Post('matches')
  createMatches(
    @Body() dto: CreateReceiptInvoiceMatchesDto,
    @IdempotencyKey() key: string,
    @Req() req: RequestWithUser,
  ) {
    return this.service.createMatches(dto, { actorId: actorOf(req), key });
  }

  @RequirePermissions(UPDATE)
  @ApiOperation({ summary: 'Gỡ hóa đơn khỏi dòng phiếu nhập' })
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @Delete('matches/:id')
  removeMatch(
    @Param('id', ParseUUIDPipe) id: string,
    @IdempotencyKey() key: string,
    @Req() req: RequestWithUser,
  ) {
    return this.service.removeMatch(id, { actorId: actorOf(req), key });
  }

  @RequirePermissions(UPDATE)
  @ApiOperation({ summary: 'Quét các dòng đang chờ và tự khớp cặp rõ ràng' })
  @HttpCode(200)
  @Post('auto-match')
  autoMatch(@Req() req: RequestWithUser) {
    return this.service.autoMatch(actorOf(req));
  }

  @RequirePermissions(UPDATE)
  @ApiOperation({ summary: 'Chốt các dòng phiếu nhập không có hóa đơn' })
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @HttpCode(200)
  @Post('no-invoice')
  confirmNoInvoice(
    @Body() dto: ReceiptNoInvoiceDto,
    @IdempotencyKey() key: string,
    @Req() req: RequestWithUser,
  ) {
    return this.service.confirmNoInvoice(dto, { actorId: actorOf(req), key });
  }

  @RequirePermissions(UPDATE)
  @ApiOperation({ summary: 'Bỏ chốt, đưa các dòng về chờ hóa đơn' })
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @HttpCode(200)
  @Post('no-invoice/revert')
  revertNoInvoice(
    @Body() dto: ReceiptNoInvoiceDto,
    @IdempotencyKey() key: string,
    @Req() req: RequestWithUser,
  ) {
    return this.service.revertNoInvoice(dto, { actorId: actorOf(req), key });
  }
}
