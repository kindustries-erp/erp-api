import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ApprovalsInboxService } from '../approvals-inbox.service';
import {
  ApprovalInboxCountResponseDto,
  ApprovalInboxListResponseDto,
} from '../dto/approvals-inbox-response.dto';
import { QueryApprovalsInboxDto } from '../dto/query-approvals-inbox.dto';

/**
 * Hộp "Chờ tôi duyệt" của người đang đăng nhập. Không gắn quyền riêng ở guard:
 * service chỉ trả loại chứng từ mà người xem có quyền duyệt, không có quyền nào thì rỗng.
 */
@ApiTags('approvals-inbox')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v2/approvals-inbox')
export class ApprovalsInboxController {
  constructor(private readonly service: ApprovalsInboxService) {}

  @Get()
  @ApiOperation({ summary: 'Chứng từ đang chờ tôi duyệt (gộp các loại)' })
  @ApiOkResponse({ type: ApprovalInboxListResponseDto })
  list(
    @Req() req: Request & { user: { sub: string } },
    @CurrentBranchId() branchId: string | undefined,
    @Query() query: QueryApprovalsInboxDto,
  ) {
    return this.service.list({ userId: req.user.sub, branchId }, query);
  }

  @Get('count')
  @ApiOperation({ summary: 'Số chứng từ đang chờ tôi duyệt, theo loại' })
  @ApiOkResponse({ type: ApprovalInboxCountResponseDto })
  count(
    @Req() req: Request & { user: { sub: string } },
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.service.count({ userId: req.user.sub, branchId });
  }
}
