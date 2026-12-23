import {
  Body,
  Controller,
  Get,
  HttpCode,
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
import { CaseEinvoiceDraftRoleDto } from '../dto/case-einvoice-draft.dto';
import { CaseEinvoiceDraftService } from '../services/case-einvoice-draft.service';

const perm = (action: ErpAction) => ({ resource: ErpResource.GARAGE, action });

interface AuditedRequest {
  user?: { sub?: string };
  beforeSnapshot?: Record<string, unknown> | null;
  afterSnapshot?: Record<string, unknown> | null;
}

/**
 * Hóa đơn nháp Viettel SInvoice của phiếu: khách hàng và bảo hiểm, mỗi bên một nháp còn hiệu lực.
 * Phiếu phải chọn "Khách muốn xuất hóa đơn". Tạo lại khi đã có nháp thì trả nháp cũ (`created: false`).
 */
@ApiTags('cases-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cases-garage')
export class CasesGarageEinvoiceDraftsController {
  constructor(private readonly drafts: CaseEinvoiceDraftService) {}

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({
    summary: 'Hóa đơn nháp SInvoice của phiếu và người mua còn tạo được',
  })
  @Get(':id/einvoice-drafts')
  list(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentBranchId() branch: string | undefined,
  ) {
    return this.drafts.list(branch, id);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({
    summary: 'PDF xem trước hóa đơn theo dữ liệu hiện tại (không lưu)',
  })
  @HttpCode(200)
  @Post(':id/einvoice-drafts/preview')
  preview(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CaseEinvoiceDraftRoleDto,
    @CurrentBranchId() branch: string | undefined,
  ) {
    return this.drafts.preview(branch, id, dto.buyerRole);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @AuditLog({
    module: 'cases-garage',
    actionType: 'CREATE_EINVOICE_DRAFT',
    entityType: 'GARAGE_CASE',
  })
  @ApiOperation({
    summary:
      'Tạo hóa đơn nháp trên SInvoice cho khách hoặc bảo hiểm; đã có thì trả nháp cũ',
  })
  @Post(':id/einvoice-drafts')
  async create(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CaseEinvoiceDraftRoleDto,
    @CurrentBranchId() branch: string | undefined,
    @Req() req: AuditedRequest,
  ) {
    const result = await this.drafts.create(
      branch,
      id,
      dto.buyerRole,
      req.user?.sub ?? '',
    );
    req.beforeSnapshot = null;
    req.afterSnapshot = result.created ? { einvoiceDraft: result.draft } : null;
    return result;
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'PDF của nháp đã gửi (dựng lại từ dữ liệu đã gửi)' })
  @Get(':id/einvoice-drafts/:draftId/pdf')
  pdf(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('draftId', new ParseUUIDPipe()) draftId: string,
    @CurrentBranchId() branch: string | undefined,
  ) {
    return this.drafts.pdf(branch, id, draftId);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @ApiOperation({
    summary: 'Tra SInvoice theo mã giao dịch: đã phát hành thì lưu số hóa đơn',
  })
  @HttpCode(200)
  @Post(':id/einvoice-drafts/:draftId/refresh')
  refresh(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('draftId', new ParseUUIDPipe()) draftId: string,
    @CurrentBranchId() branch: string | undefined,
  ) {
    return this.drafts.refresh(branch, id, draftId);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @AuditLog({
    module: 'cases-garage',
    actionType: 'REPLACE_EINVOICE_DRAFT',
    entityType: 'GARAGE_CASE',
  })
  @ApiOperation({
    summary:
      'Thay nháp theo phiếu hiện tại; phải xóa nháp cũ trên SInvoice trước, chưa xóa thì 409',
  })
  @Post(':id/einvoice-drafts/:draftId/replace')
  async replace(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('draftId', new ParseUUIDPipe()) draftId: string,
    @CurrentBranchId() branch: string | undefined,
    @Req() req: AuditedRequest,
  ) {
    const result = await this.drafts.replace(
      branch,
      id,
      draftId,
      req.user?.sub ?? '',
    );
    req.beforeSnapshot = { einvoiceDraftId: draftId };
    req.afterSnapshot = result.created ? { einvoiceDraft: result.draft } : null;
    return result;
  }
}
