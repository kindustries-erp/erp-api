import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  ApprovePostingDto,
  PostingReasonDto,
  SyncPostingDto,
} from '../dto/posting-flow.dto';
import { PostingFlowService } from '../services/posting-flow.service';

type AuthRequest = { user?: { sub?: string } };

const can = (action: ErpAction) => ({
  resource: ErpResource.JOURNAL_ENTRIES,
  action,
});

@ApiTags('api/v2/posting-flow-finance')
@ApiBearerAuth()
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
  async sync(@Body() dto: SyncPostingDto, @Req() req: AuthRequest) {
    const { sourceType, ...range } = dto;
    return {
      message: 'Đã tạo bút toán chờ duyệt',
      data: await this.flow.sync(sourceType, range, req.user?.sub ?? null),
    };
  }

  @RequirePermissions(can(ErpAction.APPROVE))
  @AuditLog({ actionType: 'APPROVE_JOURNAL' })
  @Post('approve')
  async approve(@Body() dto: ApprovePostingDto, @Req() req: AuthRequest) {
    return {
      message: 'Đã xử lý duyệt',
      data: await this.flow.approve(
        dto.ids,
        { acceptStale: dto.acceptStale },
        req.user?.sub ?? null,
      ),
    };
  }

  @RequirePermissions(can(ErpAction.REJECT))
  @AuditLog({ actionType: 'REJECT_JOURNAL' })
  @Post('reject/:id')
  async reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PostingReasonDto,
    @Req() req: AuthRequest,
  ) {
    await this.flow.reject(id, req.user?.sub ?? null, dto.reason ?? null);
    return { message: 'Đã từ chối bút toán' };
  }

  @RequirePermissions(can(ErpAction.APPROVE))
  @AuditLog({ actionType: 'CANCEL_JOURNAL' })
  @Post('cancel/:id')
  async cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PostingReasonDto,
    @Req() req: AuthRequest,
  ) {
    await this.flow.cancel(id, req.user?.sub ?? null, dto.reason ?? null);
    return { message: 'Đã hủy bút toán' };
  }
}
