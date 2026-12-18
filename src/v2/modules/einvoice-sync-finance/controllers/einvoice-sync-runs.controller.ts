import {
  Controller,
  Get,
  type MessageEvent,
  Param,
  ParseUUIDPipe,
  Query,
  Sse,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Observable } from 'rxjs';

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import {
  EinvoiceSyncRunLineListResponseDto,
  EinvoiceSyncRunListResponseDto,
  EinvoiceSyncRunResponseDto,
} from '../dto/einvoice-sync-run-response.dto';
import {
  EinvoiceSyncRunLinesQueryDto,
  EinvoiceSyncRunsQueryDto,
} from '../dto/einvoice-sync-runs-query.dto';
import { toSyncSseStream } from '../helpers/sync-sse-stream.helper';
import { EinvoiceSyncProgress } from '../services/einvoice-sync-progress.service';
import { EinvoiceSyncRunsQuery } from '../services/einvoice-sync-runs.query';
import { EINVOICE_SYNC_ROUTE } from './einvoice-sync.route';

const READ = { resource: ErpResource.INVOICES, action: ErpAction.READ };

/** Lượt đồng bộ hóa đơn: danh sách, chi tiết, log từng dòng và luồng SSE thời gian thực. */
@ApiTags('einvoice-sync-finance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller(EINVOICE_SYNC_ROUTE)
export class EinvoiceSyncRunsController {
  constructor(
    private readonly runs: EinvoiceSyncRunsQuery,
    private readonly progress: EinvoiceSyncProgress,
  ) {}

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Danh sách lượt đồng bộ (mới nhất trước)' })
  @ApiOkResponse({ type: EinvoiceSyncRunListResponseDto })
  @Get('runs')
  list(@Query() query: EinvoiceSyncRunsQueryDto) {
    return this.runs.list(query);
  }

  // Đặt trước `runs/:id` để `stream` không bị hiểu thành id
  @RequirePermissions(READ)
  @ApiOperation({
    summary: 'SSE tiến trình của mọi lượt (web lọc theo runId, nối theo seq)',
  })
  @Sse('runs/stream')
  stream(): Observable<MessageEvent> {
    return toSyncSseStream(this.progress.progress$);
  }

  @RequirePermissions(READ)
  @ApiOkResponse({ type: EinvoiceSyncRunResponseDto })
  @Get('runs/:id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.runs.findOne(id);
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Log của lượt sau afterSeq, theo seq tăng dần' })
  @ApiOkResponse({ type: EinvoiceSyncRunLineListResponseDto })
  @Get('runs/:id/lines')
  lines(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: EinvoiceSyncRunLinesQueryDto,
  ) {
    return this.runs.lines(id, query);
  }
}
