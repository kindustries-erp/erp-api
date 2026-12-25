import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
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
  InvoiceItemLinkListResponseDto,
  QueryInvoiceItemLinkDto,
  QueryOffsetCandidatesDto,
  RescanInvoiceStockDto,
  RescanInvoiceStockResponseDto,
  UpdateInvoiceItemLinkDto,
} from '../dto/invoice-stock.dto';
import { InventoryMovementsGarageInvoiceLedgerService } from '../inventory-movements-garage-invoice-ledger.service';

interface RequestWithUser {
  user?: { sub?: string };
}

const READ = {
  resource: ErpResource.GARAGE_INVOICE_STOCK,
  action: ErpAction.READ,
};
const UPDATE = {
  resource: ErpResource.GARAGE_INVOICE_STOCK,
  action: ErpAction.UPDATE,
};

/** Dòng hóa đơn và việc ghép với mã hàng garage để ghi kho hóa đơn. */
@ApiTags('inventory-movements-garage-invoice-ledger')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/inventory-movements-garage-invoice-ledger/links')
export class InvoiceItemLinkController {
  constructor(
    private readonly service: InventoryMovementsGarageInvoiceLedgerService,
  ) {}

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Dòng hóa đơn theo trạng thái ghép mã hàng' })
  @ApiOkResponse({ type: InvoiceItemLinkListResponseDto })
  @Get()
  list(@Query() query: QueryInvoiceItemLinkDto) {
    return this.service.listLinks(query);
  }

  @RequirePermissions(READ)
  @ApiOperation({
    summary: 'Các dòng hóa đơn đang bù cho từng dòng của một phiếu nhập',
  })
  @Get('receipt-offsets/:receiptId')
  receiptOffsets(@Param('receiptId', new ParseUUIDPipe()) receiptId: string) {
    return this.service.receiptOffsets(receiptId);
  }

  @RequirePermissions(READ)
  @ApiOperation({
    summary: 'Dòng phiếu nhập không hóa đơn có thể bù cho một dòng hóa đơn',
  })
  @Get(':invoiceItemId/offset-candidates')
  offsetCandidates(
    @Param('invoiceItemId', new ParseUUIDPipe()) invoiceItemId: string,
    @Query() query: QueryOffsetCandidatesDto,
  ) {
    return this.service.offsetCandidates(invoiceItemId, query.itemCode);
  }

  @RequirePermissions(UPDATE)
  @ApiOperation({
    summary: 'Quét lại hóa đơn trong khoảng ngày để tự ghép và ghi kho hóa đơn',
  })
  @ApiOkResponse({ type: RescanInvoiceStockResponseDto })
  @HttpCode(200)
  @Post('rescan')
  rescan(@Body() dto: RescanInvoiceStockDto, @Req() req: RequestWithUser) {
    return this.service.rescan(dto, req.user?.sub ?? null);
  }

  @RequirePermissions(UPDATE)
  @ApiOperation({
    summary: 'Ghép tay một dòng hóa đơn với mã hàng, hoặc bỏ qua dòng',
  })
  @Patch(':invoiceItemId')
  update(
    @Param('invoiceItemId', new ParseUUIDPipe()) invoiceItemId: string,
    @Body() dto: UpdateInvoiceItemLinkDto,
    @Req() req: RequestWithUser,
  ) {
    return this.service.setLink(invoiceItemId, dto, req.user?.sub ?? null);
  }
}
