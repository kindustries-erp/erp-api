import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import { InvoiceAdjustedLinesDto } from '../dto/invoice-adjusted-lines.dto';
import { INVOICE_MESSAGES } from '../invoice-messages';
import { InvoiceAdjustedLinesService } from '../services/invoice-adjusted-lines.service';
import { InvoiceDocumentsQueryService } from '../services/invoice-documents-query.service';

const READ_INVOICE = { resource: ErpResource.INVOICES, action: ErpAction.READ };
const READ_JOURNAL = {
  resource: ErpResource.JOURNAL_ENTRIES,
  action: ErpAction.READ,
};

/** Bút toán, chứng từ liên kết và dòng hàng sau điều chỉnh của một hóa đơn (chỉ đọc). */
@ApiTags('invoices')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
// Đã rà lọc chi nhánh: mọi route đi qua `:id` hóa đơn, guard kiểm chi nhánh của hóa đơn.
@BranchScoped({ record: { table: 'finance_invoices' } })
@Controller('api/v2/invoices/:id')
export class InvoiceDocumentsController {
  constructor(
    private readonly documents: InvoiceDocumentsQueryService,
    private readonly lines: InvoiceAdjustedLinesService,
  ) {}

  @RequirePermissions(READ_INVOICE)
  @ApiOperation({
    summary: 'Dòng hàng sau các hóa đơn điều chỉnh đã ghép; rỗng khi chưa có',
  })
  @ApiOkResponse({ type: InvoiceAdjustedLinesDto })
  @Get('adjusted-lines')
  adjustedLines(@Param('id', ParseUUIDPipe) id: string) {
    return this.lines.find(id);
  }

  @RequirePermissions(READ_INVOICE, READ_JOURNAL)
  @ApiOperation({ summary: 'Bút toán của hóa đơn, null khi chưa hạch toán' })
  @Get('journal-entry')
  async journalEntry(@Param('id', ParseUUIDPipe) id: string) {
    return {
      message: INVOICE_MESSAGES.FETCHED,
      data: await this.documents.journalEntry(id),
    };
  }

  @RequirePermissions(READ_INVOICE)
  @ApiOperation({ summary: 'Sơ đồ chứng từ liên kết của hóa đơn' })
  @Get('traceability')
  async traceability(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: { user?: { sub?: string } },
  ) {
    return {
      message: INVOICE_MESSAGES.FETCHED,
      data: await this.documents.traceabilityGraph(id, req.user?.sub),
    };
  }
}
