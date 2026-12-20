import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiExtraModels,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import {
  QueryStockBalanceColumnOptionsDto,
  QueryStockBalanceDto,
  QueryStockTransactionDto,
  StockBalanceStatsResponseDto,
  StockTransactionListResponseDto,
} from '@/v2/core/flows/inventory-movements';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  InvoiceStockBalanceItemDto,
  InvoiceStockBalanceListResponseDto,
} from '../dto/invoice-stock.dto';
import { InventoryMovementsGarageInvoiceLedgerService } from '../inventory-movements-garage-invoice-ledger.service';

const READ = {
  resource: ErpResource.GARAGE_INVOICE_STOCK,
  action: ErpAction.READ,
};

/** Danh mục xuất hóa đơn: tồn kho hóa đơn theo mã hàng và thẻ kho hóa đơn. Chỉ đọc. */
@ApiTags('inventory-movements-garage-invoice-ledger')
@ApiBearerAuth()
@ApiExtraModels(InvoiceStockBalanceItemDto)
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/inventory-movements-garage-invoice-ledger')
export class InvoiceLedgerController {
  constructor(
    private readonly service: InventoryMovementsGarageInvoiceLedgerService,
  ) {}

  @RequirePermissions(READ)
  @ApiOperation({
    summary: 'Danh mục xuất hóa đơn: tồn kho hóa đơn kèm tồn kho thật',
  })
  @ApiOkResponse({ type: InvoiceStockBalanceListResponseDto })
  @Get('balances')
  balances(@Query() query: QueryStockBalanceDto) {
    return this.service.listBalances(query);
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Số liệu tổng quan kho hóa đơn (chip tabs)' })
  @ApiOkResponse({ type: StockBalanceStatsResponseDto })
  @Get('stats')
  stats() {
    return this.service.stats();
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Gợi ý giá trị cột cho bộ lọc tiêu đề bảng' })
  @Get('column-options')
  columnOptions(@Query() query: QueryStockBalanceColumnOptionsDto) {
    return this.service.columnOptions(query);
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Thẻ kho hóa đơn của một mã hàng' })
  @ApiOkResponse({ type: StockTransactionListResponseDto })
  @Get('transactions')
  transactions(@Query() query: QueryStockTransactionDto) {
    return this.service.listTransactions(query);
  }
}
