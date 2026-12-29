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
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { type FlowCommandMeta, internalFlowMeta } from '@/v2/core/flows/base';
import {
  IDEMPOTENCY_KEY_HEADER,
  IdempotencyKey,
} from '@/v2/core/platform/flow-idempotency';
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
  user?: { sub?: string };
  beforeSnapshot?: Record<string, unknown> | null;
  afterSnapshot?: Record<string, unknown> | null;
}

const metaOf = (req: AuditedRequest, key: string): FlowCommandMeta => ({
  ...internalFlowMeta(req.user?.sub ?? null),
  idempotencyKey: key,
});

/** Gắn, gỡ hóa đơn liên kết của phiếu. Bắt buộc `Idempotency-Key`, trả `FlowResult`. */
@ApiTags('cases-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cases-garage')
export class CasesGarageLinkedInvoicesController {
  constructor(private readonly links: CaseLinkedInvoiceCommandService) {}

  @RequirePermissions(perm(ErpAction.UPDATE))
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @audit('LINK_INVOICE')
  @ApiOperation({ summary: 'Gắn hóa đơn vào phiếu; hóa đơn đã gắn thì bỏ qua' })
  @Post(':id/linked-invoices')
  async link(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CreateCaseLinkedInvoicesDto,
    @IdempotencyKey() key: string,
    @CurrentBranchId() branch: string | undefined,
    @Req() req: AuditedRequest,
  ) {
    const result = await this.links.link(
      branch,
      id,
      dto.items,
      metaOf(req, key),
    );
    const { created, excludeFromDebt } = result.data;
    req.beforeSnapshot = null;
    req.afterSnapshot = {
      linkedInvoices: created,
      ...(excludeFromDebt !== null ? { excludeFromDebt } : {}),
    };
    return result;
  }

  @RequirePermissions(perm(ErpAction.DELETE))
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @audit('UNLINK_INVOICE')
  @ApiOperation({
    summary: 'Gỡ hóa đơn khỏi phiếu; không sửa hóa đơn hay cấn trừ',
  })
  @Delete(':id/linked-invoices/:linkedId')
  async unlink(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('linkedId', new ParseUUIDPipe()) linkedId: string,
    @IdempotencyKey() key: string,
    @CurrentBranchId() branch: string | undefined,
    @Req() req: AuditedRequest,
  ) {
    const result = await this.links.unlink(
      branch,
      id,
      linkedId,
      metaOf(req, key),
    );
    const { removed, excludeFromDebt } = result.data;
    req.beforeSnapshot = { linkedInvoice: removed };
    req.afterSnapshot = excludeFromDebt !== null ? { excludeFromDebt } : null;
    return result;
  }
}
