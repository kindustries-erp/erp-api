import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  QueryStockBalanceColumnOptionsDto,
  QueryStockBalanceDto,
  QueryStockTransactionDto,
  StockBalanceListResponseDto,
  StockBalanceStatsResponseDto,
  StockTransactionListResponseDto,
} from '@/v2/core/flows/inventory-movements';
import {
  GarageItemWarehouseListDto,
  QueryGarageItemWarehouseDto,
  QueryGarageStockStatsDto,
} from '../dto/garage-item-warehouse.dto';
import { InventoryMovementsGarageLedgerService } from '../inventory-movements-garage-ledger.service';

@ApiTags('inventory-movements-garage-ledger')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/inventory-movements-garage-ledger')
export class InventoryMovementsGarageLedgerController {
  constructor(
    private readonly service: InventoryMovementsGarageLedgerService,
  ) {}

  @RequirePermissions({
    resource: ErpResource.GARAGE_STOCK_LEDGER,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Tồn kho Garage theo mã hàng' })
  @ApiOkResponse({ type: StockBalanceListResponseDto })
  @Get('balances')
  balances(@Query() query: QueryStockBalanceDto) {
    return this.service.listBalances(query);
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_STOCK_LEDGER,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Phân bổ một mã hàng theo kho' })
  @ApiOkResponse({ type: GarageItemWarehouseListDto })
  @Get('item-warehouses')
  itemWarehouses(@Query() query: QueryGarageItemWarehouseDto) {
    return this.service.warehousesOfItem(query.itemCode);
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_STOCK_LEDGER,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Số liệu tổng quan tồn kho Garage (chip tabs)' })
  @ApiOkResponse({ type: StockBalanceStatsResponseDto })
  @Get('stats')
  stats(@Query() query: QueryGarageStockStatsDto) {
    return this.service.stats(query.warehouseId);
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_STOCK_LEDGER,
    action: ErpAction.READ,
  })
  @ApiOperation({
    summary: 'Gợi ý giá trị cột cho bộ lọc tiêu đề bảng tồn kho',
  })
  @Get('column-options')
  columnOptions(@Query() query: QueryStockBalanceColumnOptionsDto) {
    return this.service.columnOptions(query);
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_STOCK_LEDGER,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Thẻ kho Garage của một mã hàng' })
  @ApiOkResponse({ type: StockTransactionListResponseDto })
  @Get('transactions')
  transactions(@Query() query: QueryStockTransactionDto) {
    return this.service.listTransactions(query);
  }
}
