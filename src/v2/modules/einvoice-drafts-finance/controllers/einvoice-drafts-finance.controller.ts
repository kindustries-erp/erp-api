import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { QueryEinvoiceDraftsDto } from '../dto/einvoice-draft-list.dto';
import {
  CreateManualEinvoiceDto,
  ManualEinvoiceDto,
  ReplaceEinvoiceDraftDto,
} from '../dto/manual-einvoice.dto';
import { EinvoiceDraftActionsService } from '../services/einvoice-draft-actions.service';
import { EinvoiceDraftsQueryService } from '../services/einvoice-drafts-query.service';

const perm = (action: ErpAction) => ({
  resource: ErpResource.INVOICES,
  action,
});

interface AuditedRequest {
  user?: { sub?: string };
  beforeSnapshot?: Record<string, unknown> | null;
  afterSnapshot?: Record<string, unknown> | null;
}

/** Hóa đơn nháp Viettel SInvoice của mọi loại chứng từ, và nháp nhập tay. */
@ApiTags('einvoice-drafts-finance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/einvoice-drafts-finance')
export class EinvoiceDraftsFinanceController {
  constructor(
    private readonly query: EinvoiceDraftsQueryService,
    private readonly actions: EinvoiceDraftActionsService,
  ) {}

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Danh sách hóa đơn nháp của mọi loại chứng từ' })
  @Get()
  findAll(
    @Query() dto: QueryEinvoiceDraftsDto,
    @CurrentBranchId() branch: string | undefined,
  ) {
    return this.query.findAll(branch, dto);
  }

  @RequirePermissions(perm(ErpAction.CREATE))
  @ApiOperation({ summary: 'PDF xem trước hóa đơn nhập tay (không lưu)' })
  @HttpCode(200)
  @Post('manual/preview')
  previewManual(
    @Body() dto: ManualEinvoiceDto,
    @CurrentBranchId() branch: string | undefined,
  ) {
    return this.actions.previewManual(branch, dto);
  }

  @RequirePermissions(perm(ErpAction.CREATE))
  @AuditLog({
    module: 'einvoice-drafts-finance',
    actionType: 'CREATE_EINVOICE_DRAFT',
    entityType: 'EINVOICE_DRAFT',
  })
  @ApiOperation({ summary: 'Tạo hóa đơn nháp nhập tay trên SInvoice' })
  @Post('manual')
  async createManual(
    @Body() dto: CreateManualEinvoiceDto,
    @CurrentBranchId() branch: string | undefined,
    @Req() req: AuditedRequest,
  ) {
    const result = await this.actions.createManual(
      branch,
      dto,
      req.user?.sub ?? '',
    );
    req.beforeSnapshot = null;
    req.afterSnapshot = result.created ? { einvoiceDraft: result.draft } : null;
    return result;
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'PDF của nháp đã gửi' })
  @Get(':id/pdf')
  pdf(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentBranchId() branch: string | undefined,
  ) {
    return this.actions.pdf(branch, id);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Tra trạng thái nháp trên SInvoice' })
  @HttpCode(200)
  @Post(':id/refresh')
  refresh(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentBranchId() branch: string | undefined,
  ) {
    return this.actions.refresh(branch, id);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @AuditLog({
    module: 'einvoice-drafts-finance',
    actionType: 'REPLACE_EINVOICE_DRAFT',
    entityType: 'EINVOICE_DRAFT',
  })
  @ApiOperation({
    summary:
      'Thay nháp; phải xóa nháp cũ trên SInvoice trước, chưa xóa thì 409',
  })
  @Post(':id/replace')
  async replace(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ReplaceEinvoiceDraftDto,
    @CurrentBranchId() branch: string | undefined,
    @Req() req: AuditedRequest,
  ) {
    const result = await this.actions.replace(
      branch,
      id,
      dto.manual,
      req.user?.sub ?? '',
    );
    req.beforeSnapshot = { einvoiceDraftId: id };
    req.afterSnapshot = result.created ? { einvoiceDraft: result.draft } : null;
    return result;
  }
}
