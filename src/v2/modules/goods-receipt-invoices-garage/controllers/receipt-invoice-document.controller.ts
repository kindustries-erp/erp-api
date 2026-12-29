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
  MatchReceiptInvoiceDto,
  QueryReceiptInvoicesDto,
  ReceiptInvoiceOptionsDto,
  ReceiptInvoiceProposalDto,
} from '../dto/receipt-invoice-document.dto';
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

/** Chọn một hóa đơn cho cả phiếu nhập kho Garage: danh sách, bảng xếp sẵn, khớp và gỡ. */
@ApiTags('goods-receipt-invoices-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/goods-receipt-invoices-garage/receipts/:receiptId/invoices')
export class ReceiptInvoiceDocumentController {
  constructor(private readonly service: GoodsReceiptInvoicesGarageService) {}

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Hóa đơn mua chọn được cho phiếu nhập' })
  @ApiOkResponse({ type: ReceiptInvoiceOptionsDto })
  @Get()
  list(
    @Param('receiptId', ParseUUIDPipe) receiptId: string,
    @Query() query: QueryReceiptInvoicesDto,
  ) {
    return this.service.invoicesOfReceipt(receiptId, query);
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Xếp sẵn từng món của phiếu với dòng hóa đơn' })
  @ApiOkResponse({ type: ReceiptInvoiceProposalDto })
  @Get(':invoiceId')
  proposal(
    @Param('receiptId', ParseUUIDPipe) receiptId: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
  ) {
    return this.service.proposal(receiptId, invoiceId);
  }

  @RequirePermissions(UPDATE)
  @ApiOperation({
    summary: 'Khớp hóa đơn cho cả phiếu, gắn mã và nhớ tên hàng',
  })
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @HttpCode(200)
  @Post(':invoiceId')
  match(
    @Param('receiptId', ParseUUIDPipe) receiptId: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Body() dto: MatchReceiptInvoiceDto,
    @IdempotencyKey() key: string,
    @Req() req: RequestWithUser,
  ) {
    return this.service.matchInvoice(receiptId, invoiceId, dto, {
      actorId: req.user?.sub ?? null,
      key,
    });
  }

  @RequirePermissions(UPDATE)
  @ApiOperation({ summary: 'Gỡ cả hóa đơn khỏi phiếu nhập' })
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @Delete(':invoiceId')
  remove(
    @Param('receiptId', ParseUUIDPipe) receiptId: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @IdempotencyKey() key: string,
    @Req() req: RequestWithUser,
  ) {
    return this.service.removeInvoice(receiptId, invoiceId, {
      actorId: req.user?.sub ?? null,
      key,
    });
  }
}
