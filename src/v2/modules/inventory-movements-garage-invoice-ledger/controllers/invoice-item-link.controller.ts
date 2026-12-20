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
  RescanInvoiceStockDto,
  RescanInvoiceStockResponseDto,
  UpdateInvoiceItemLinkDto,
} from '../dto/invoice-stock.dto';
import { InventoryMovementsGarageInvoiceLedgerService } from '../inventory-movements-garage-invoice-ledger.service';

interface RequestWithUser {
  user?: { sub?: string };
}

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

  @RequirePermissions({
    resource: ErpResource.GARAGE_INVOICE_STOCK,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Dòng hóa đơn theo trạng thái ghép mã hàng' })
  @ApiOkResponse({ type: InvoiceItemLinkListResponseDto })
  @Get()
  list(@Query() query: QueryInvoiceItemLinkDto) {
    return this.service.listLinks(query);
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
