import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { FlowCommandDto, toFlowMeta } from '@/v2/core/flows/base';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import {
  IDEMPOTENCY_KEY_HEADER,
  IdempotencyKey,
} from '@/v2/core/platform/flow-idempotency';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import { LinkGarageManagementDto } from '../dto/garage-management-link.dto';
import {
  QueryDraftManagementCandidatesDto,
  QueryManagementCandidatesDto,
} from '../dto/query-management-candidates.dto';
import { GarageManagementCandidatesService } from '../services/garage-management-candidates.service';
import { GarageVoucherManagementLinkService } from '../services/garage-voucher-management-link.service';
import { actorOf, type RequestWithUser } from './flow-controller.helper';

const audit = (actionType: string) =>
  AuditLog({
    module: 'GARAGE_CASHFLOW',
    actionType,
    entityType: 'CASHFLOW_VOUCHER_GARAGE',
  });

const userIdOf = (req: RequestWithUser): string => actorOf(req) ?? '';

/**
 * Xem, tìm, gắn, gỡ dòng tiền V2 (sao kê NH, sổ quỹ) của phiếu thu chi garage. Gắn, gỡ chỉ đổi liên kết
 * bằng chứng tiền, không đổi số tiền, phân bổ nợ hay cấn trừ hóa đơn; bắt buộc `Idempotency-Key`, trả
 * `FlowResult`, và cần thêm quyền xem nguồn của dòng tiền (sao kê hoặc sổ quỹ).
 */
@ApiTags('cashflow-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cashflow-garage/vouchers')
export class GarageManagementLinkController {
  constructor(
    private readonly links: GarageVoucherManagementLinkService,
    private readonly lines: GarageManagementCandidatesService,
  ) {}

  @RequirePermissions({
    resource: ErpResource.GARAGE_CASHFLOW,
    action: ErpAction.READ,
  })
  @ApiOperation({
    summary: 'Gợi ý và tìm dòng sao kê / sổ quỹ cho phiếu đang soạn',
  })
  @Get('management-candidates')
  draftCandidates(
    @Query() query: QueryDraftManagementCandidatesDto,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.lines.draftCandidates(userIdOf(req), branchId, query);
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_CASHFLOW,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Dòng sao kê / sổ quỹ phiếu đang gắn' })
  @Get(':id/management-link')
  view(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.lines.view(userIdOf(req), branchId, id);
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_CASHFLOW,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({ summary: 'Gợi ý và tìm dòng sao kê / sổ quỹ để gắn' })
  @Get(':id/management-candidates')
  candidates(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: QueryManagementCandidatesDto,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.lines.candidates(userIdOf(req), branchId, id, query);
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_CASHFLOW,
    action: ErpAction.UPDATE,
  })
  @audit('MANAGEMENT_LINK')
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @ApiOperation({ summary: 'Gắn phiếu vào dòng sao kê / sổ quỹ' })
  @Post(':id/management-link')
  async link(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LinkGarageManagementDto,
    @IdempotencyKey() key: string,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    await this.lines.assertCanLink(userIdOf(req), id, dto.managementVoucherId);
    return this.links.link(
      branchId,
      id,
      dto.managementVoucherId,
      toFlowMeta(dto, key, actorOf(req)),
    );
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_CASHFLOW,
    action: ErpAction.UPDATE,
  })
  @audit('MANAGEMENT_UNLINK')
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @ApiOperation({ summary: 'Gỡ phiếu khỏi dòng sao kê / sổ quỹ' })
  @Delete(':id/management-link')
  async unlink(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FlowCommandDto,
    @IdempotencyKey() key: string,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    await this.lines.assertCanUnlink(userIdOf(req), branchId, id);
    return this.links.unlink(branchId, id, toFlowMeta(dto, key, actorOf(req)));
  }
}
