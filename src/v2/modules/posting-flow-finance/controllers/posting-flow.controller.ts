import {
  Body,
  Controller,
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
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { FlowCommandDto, toFlowMeta } from '@/v2/core/flows/base';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import {
  IDEMPOTENCY_KEY_HEADER,
  IdempotencyKey,
} from '@/v2/core/platform/flow-idempotency';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { ApprovePostingDto, SyncPostingDto } from '../dto/posting-flow.dto';
import { PostingFlowService } from '../services/posting-flow.service';

type AuthRequest = { user?: { sub?: string } };

const can = (action: ErpAction) => ({
  resource: ErpResource.JOURNAL_ENTRIES,
  action,
});

/** Mọi lệnh trả `FlowResult` và bắt buộc header `Idempotency-Key`; lỗi là 400 `{ message, issues }`. */
@ApiTags('api/v2/posting-flow-finance')
@ApiBearerAuth()
@ApiHeader(IDEMPOTENCY_KEY_HEADER)
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/posting-flow-finance')
export class PostingFlowController {
  constructor(private readonly flow: PostingFlowService) {}

  @RequirePermissions(can(ErpAction.CREATE))
  @ApiOperation({
    summary: 'Dựng hoặc cập nhật bút toán chờ duyệt theo khoảng ngày',
  })
  @AuditLog({ actionType: 'SYNC_POSTING' })
  @Post('sync')
  sync(
    @Body() dto: SyncPostingDto,
    @IdempotencyKey() key: string,
    @Req() req: AuthRequest,
  ) {
    const { scope, dateFrom, dateTo, ids } = dto;
    return this.flow.sync(
      scope,
      { dateFrom, dateTo, ids },
      toFlowMeta(dto, key, req.user?.sub),
    );
  }

  @RequirePermissions(can(ErpAction.APPROVE))
  @ApiOperation({ summary: 'Duyệt bút toán, trả kết quả từng dòng' })
  @AuditLog({ actionType: 'APPROVE_JOURNAL' })
  @Post('approve')
  approve(
    @Body() dto: ApprovePostingDto,
    @IdempotencyKey() key: string,
    @Req() req: AuthRequest,
  ) {
    return this.flow.approve(
      dto.ids,
      { acceptStale: dto.acceptStale },
      toFlowMeta(dto, key, req.user?.sub),
    );
  }

  @RequirePermissions(can(ErpAction.REJECT))
  @ApiOperation({ summary: 'Từ chối bút toán chờ duyệt, `note` là lý do' })
  @AuditLog({ actionType: 'REJECT_JOURNAL' })
  @Post('reject/:id')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FlowCommandDto,
    @IdempotencyKey() key: string,
    @Req() req: AuthRequest,
  ) {
    return this.flow.reject(id, toFlowMeta(dto, key, req.user?.sub));
  }

  @RequirePermissions(can(ErpAction.APPROVE))
  @ApiOperation({ summary: 'Hủy bút toán đã ghi sổ, `note` là lý do' })
  @AuditLog({ actionType: 'CANCEL_JOURNAL' })
  @Post('cancel/:id')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FlowCommandDto,
    @IdempotencyKey() key: string,
    @Req() req: AuthRequest,
  ) {
    return this.flow.cancel(id, toFlowMeta(dto, key, req.user?.sub));
  }
}
