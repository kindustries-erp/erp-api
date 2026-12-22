import {
  Body,
  Controller,
  Delete,
  Param,
  ParseUUIDPipe,
  Post,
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
import { CreateCaseLinkedInvoicesDto } from '../dto/case-linked-invoice.dto';
import { CaseLinkedInvoiceCommandService } from '../services/case-linked-invoice-command.service';

const perm = (action: ErpAction) => ({ resource: ErpResource.GARAGE, action });
const audit = (actionType: string) =>
  AuditLog({ module: 'cases-garage', actionType, entityType: 'GARAGE_CASE' });

/** Interceptor audit v2 đọc hai ảnh chụp này; entityId là `:id` của phiếu. */
interface AuditedRequest {
  beforeSnapshot?: Record<string, unknown> | null;
  afterSnapshot?: Record<string, unknown> | null;
}

/** Gắn, gỡ hóa đơn liên kết của phiếu (ghi bảng V1). Response: `{ message, data }`. */
@ApiTags('cases-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cases-garage')
export class CasesGarageLinkedInvoicesController {
  constructor(private readonly links: CaseLinkedInvoiceCommandService) {}

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('LINK_INVOICE')
  @ApiOperation({ summary: 'Gắn hóa đơn vào phiếu; hóa đơn đã gắn thì bỏ qua' })
  @Post(':id/linked-invoices')
  async link(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CreateCaseLinkedInvoicesDto,
    @CurrentBranchId() branch: string | undefined,
    @Req() req: AuditedRequest,
  ) {
    const result = await this.links.link(branch, id, dto);
    req.beforeSnapshot = null;
    req.afterSnapshot = {
      linkedInvoices: result.created,
      ...(result.excludeFromDebt !== null
        ? { excludeFromDebt: result.excludeFromDebt }
        : {}),
    };
    return { message: 'Đã gắn hóa đơn', data: result };
  }

  @RequirePermissions(perm(ErpAction.DELETE))
  @audit('UNLINK_INVOICE')
  @ApiOperation({
    summary: 'Gỡ hóa đơn khỏi phiếu; không sửa hóa đơn hay cấn trừ',
  })
  @Delete(':id/linked-invoices/:linkedId')
  async unlink(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('linkedId', new ParseUUIDPipe()) linkedId: string,
    @CurrentBranchId() branch: string | undefined,
    @Req() req: AuditedRequest,
  ) {
    const result = await this.links.unlink(branch, id, linkedId);
    req.beforeSnapshot = { linkedInvoice: result.removed };
    req.afterSnapshot =
      result.excludeFromDebt !== null
        ? { excludeFromDebt: result.excludeFromDebt }
        : null;
    return { message: 'Đã gỡ hóa đơn', data: result };
  }
}
