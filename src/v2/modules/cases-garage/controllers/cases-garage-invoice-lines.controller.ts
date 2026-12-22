import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ReplaceCaseInvoiceLinesDto } from '../dto/case-invoice-line.dto';
import { CaseInvoiceLineService } from '../services/case-invoice-line.service';

const perm = (action: ErpAction) => ({ resource: ErpResource.GARAGE, action });

interface AuditedRequest {
  user?: { sub?: string };
  beforeSnapshot?: Record<string, unknown> | null;
  afterSnapshot?: Record<string, unknown> | null;
}

/**
 * Dòng xuất hóa đơn của phiếu (chế độ "Xuất hóa đơn theo hạng mục riêng"). Bật/tắt chế độ gửi kèm
 * `separateInvoiceLines` ở `PUT :id/invoice-lines` để ghi cùng bộ dòng; `PATCH :id/config` vẫn nhận cờ này.
 * Tổng có thuế phải bằng tổng phiếu; không ảnh hưởng tiền, công nợ.
 */
@ApiTags('cases-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cases-garage')
export class CasesGarageInvoiceLinesController {
  constructor(private readonly invoiceLines: CaseInvoiceLineService) {}

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({
    summary: 'Bản nháp dòng hóa đơn sao chép từ dòng thực làm (không lưu)',
  })
  @Get(':id/invoice-lines/draft-from-actual')
  draft(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentBranchId() branch: string | undefined,
  ) {
    return this.invoiceLines.draftFromActual(branch, id);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({
    summary: 'Dòng xuất hóa đơn của phiếu kèm tổng so với tổng phiếu',
  })
  @Get(':id/invoice-lines')
  list(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentBranchId() branch: string | undefined,
  ) {
    return this.invoiceLines.list(branch, id);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @AuditLog({
    module: 'cases-garage',
    actionType: 'UPDATE_INVOICE_LINES',
    entityType: 'GARAGE_CASE',
  })
  @ApiOperation({
    summary:
      'Bật/tắt chế độ và thay cả bộ dòng hóa đơn trong một transaction; tổng phải bằng tổng phiếu',
  })
  @Put(':id/invoice-lines')
  async replace(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ReplaceCaseInvoiceLinesDto,
    @CurrentBranchId() branch: string | undefined,
    @Req() req: AuditedRequest,
  ) {
    const { before, separateInvoiceLines, ...result } =
      await this.invoiceLines.replace(
        branch,
        id,
        dto.items,
        req.user?.sub ?? '',
        dto.separateInvoiceLines,
      );
    req.beforeSnapshot = {
      separateInvoiceLines: separateInvoiceLines.before,
      invoiceLines: before,
    };
    req.afterSnapshot = {
      separateInvoiceLines: separateInvoiceLines.after,
      invoiceLines: result.items,
    };
    return result;
  }
}
