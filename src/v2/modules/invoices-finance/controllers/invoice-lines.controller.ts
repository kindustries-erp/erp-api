import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { ColumnOptionsResponseDto } from '@/common/dto/column-options-response.dto';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import { InvoiceLineItemListResponseDto } from '../dto/invoice-line-item.dto';
import { InvoiceLineListResponseDto } from '../dto/invoice-line-list.dto';
import {
  ColumnOptionsInvoiceLinesDto,
  QueryInvoiceLinesDto,
} from '../dto/query-invoice-lines.dto';
import { InvoiceLineItemsQueryService } from '../services/invoice-line-items-query.service';
import { InvoiceLinesQueryService } from '../services/invoice-lines-query.service';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';

const READ_INVOICE = { resource: ErpResource.INVOICES, action: ErpAction.READ };

/** Bảng kê dòng hàng của nhiều hóa đơn (chỉ đọc). Phải đăng ký trước route `invoices/:id`. */
@ApiTags('invoices')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped()
@Controller('api/v2/invoices/lines')
export class InvoiceLinesController {
  constructor(
    private readonly lines: InvoiceLinesQueryService,
    private readonly items: InvoiceLineItemsQueryService,
  ) {}

  @RequirePermissions(READ_INVOICE)
  @ApiOperation({ summary: 'Dòng hàng theo chiều hóa đơn và MST đối tác' })
  @ApiOkResponse({ type: InvoiceLineListResponseDto })
  @Get()
  findAll(
    @Query() query: QueryInvoiceLinesDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.lines.findAll(query, branchId);
  }

  @RequirePermissions(READ_INVOICE)
  @ApiOperation({ summary: 'Giá trị của một cột theo bộ lọc các cột khác' })
  @ApiOkResponse({ type: ColumnOptionsResponseDto })
  @Get('column-options')
  columnOptions(
    @Query() query: ColumnOptionsInvoiceLinesDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.lines.findColumnOptions(query, branchId);
  }

  @RequirePermissions(READ_INVOICE)
  @ApiOperation({ summary: 'Dòng hàng gom theo mặt hàng' })
  @ApiOkResponse({ type: InvoiceLineItemListResponseDto })
  @Get('items')
  findItems(
    @Query() query: QueryInvoiceLinesDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.items.findAll(query, branchId);
  }

  @RequirePermissions(READ_INVOICE)
  @ApiOperation({ summary: 'Giá trị của một cột trong bảng theo mặt hàng' })
  @ApiOkResponse({ type: ColumnOptionsResponseDto })
  @Get('items/column-options')
  itemColumnOptions(
    @Query() query: ColumnOptionsInvoiceLinesDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.items.findColumnOptions(query, branchId);
  }
}
