import {
  Body,
  Controller,
  DefaultValuePipe,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction } from '@/v2/core/platform/rbac';
import {
  PutInUseDto,
  QueryFixedAssetDto,
  UpdateFixedAssetDto,
} from '../dto/fixed-asset.dto';
import { CreateAssetMovementDto } from '../dto/asset-movement.dto';
import { buildAssetWorkbook } from '../export/asset-workbook.builder';
import { AssetMovementService } from '../services/asset-movement.service';
import { FixedAssetCommandService } from '../services/fixed-asset-command.service';
import { FixedAssetQueryService } from '../services/fixed-asset-query.service';
import {
  actorOf,
  auditAssets,
  canAssets,
  type RequestWithUser,
  sendXlsx,
} from './controller.helpers';

/** Sổ tài sản. Không có route tạo: tài sản mới sinh từ lần nhận trên đơn mua, số đầu kỳ có route riêng. */
@ApiTags('fixed_assets')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped({ record: { table: 'fixed_assets_finance' } })
@Controller('api/v2/fixed-assets-finance/assets')
export class FixedAssetsController {
  constructor(
    private readonly query: FixedAssetQueryService,
    private readonly command: FixedAssetCommandService,
    private readonly movements: AssetMovementService,
  ) {}

  @RequirePermissions(canAssets(ErpAction.READ))
  @ApiOperation({ summary: 'Danh sách tài sản' })
  @Get()
  list(
    @Query() query: QueryFixedAssetDto,
    @CurrentBranchId() branchId?: string,
  ) {
    return this.query.list(query, branchId);
  }

  @RequirePermissions(canAssets(ErpAction.READ))
  @ApiOperation({ summary: 'Số thẻ theo trạng thái và loại' })
  @Get('stats')
  stats(@CurrentBranchId() branchId?: string) {
    return this.query.stats(branchId);
  }

  @RequirePermissions(canAssets(ErpAction.READ))
  @ApiOperation({ summary: 'Giá trị lọc của một cột' })
  @Get('column-options')
  columnOptions(
    @Query('column') column: string,
    @Query('search') search: string | undefined,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('pageSize', new DefaultValuePipe(20), ParseIntPipe) size: number,
    @Query('filters') filters: string | undefined,
    @CurrentBranchId() branchId?: string,
  ) {
    return this.query.columnOptions(
      column,
      search,
      page,
      size,
      filters,
      branchId,
    );
  }

  @RequirePermissions(canAssets(ErpAction.READ))
  @AuditLog(auditAssets('EXPORT_EXCEL'))
  @ApiOperation({ summary: 'Xuất Excel theo bộ lọc' })
  @Get('export')
  async export(
    @Query() query: QueryFixedAssetDto,
    @CurrentBranchId() branchId: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const rows = await this.query.listAll(query, branchId);
    sendXlsx(res, await buildAssetWorkbook(rows), 'So_tai_san.xlsx');
  }

  @RequirePermissions(canAssets(ErpAction.READ))
  @ApiOperation({ summary: 'Chi tiết thẻ: tỷ lệ chia, số đã trích, lịch sử' })
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.query.findOne(id);
  }

  @RequirePermissions(canAssets(ErpAction.UPDATE))
  @AuditLog(auditAssets('UPDATE'))
  @ApiOperation({ summary: 'Sửa thông tin, người giữ, tỷ lệ chia chi phí' })
  @Patch(':id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateFixedAssetDto,
    @Req() req: RequestWithUser,
  ) {
    await this.command.update(id, dto, actorOf(req));
    return this.query.findOne(id);
  }

  @RequirePermissions(canAssets(ErpAction.UPDATE))
  @AuditLog(auditAssets('PUT_IN_USE'))
  @ApiOperation({ summary: 'Đưa thẻ nháp vào sử dụng' })
  @Post(':id/put-in-use')
  async putInUse(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PutInUseDto,
    @Req() req: RequestWithUser,
  ) {
    await this.command.putInUse(id, dto, actorOf(req));
    return this.query.findOne(id);
  }

  @RequirePermissions(canAssets(ErpAction.UPDATE))
  @AuditLog(auditAssets('BACK_TO_DRAFT'))
  @ApiOperation({ summary: 'Trả về nháp khi chưa khấu hao' })
  @Post(':id/back-to-draft')
  async backToDraft(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
  ) {
    await this.command.backToDraft(id, actorOf(req));
    return this.query.findOne(id);
  }

  @RequirePermissions(canAssets(ErpAction.UPDATE))
  @AuditLog(auditAssets('MOVEMENT'))
  @ApiOperation({
    summary: 'Lập phiếu điều chuyển, điều chỉnh, thanh lý hoặc báo mất',
  })
  @Post(':id/movements')
  move(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateAssetMovementDto,
    @Req() req: RequestWithUser,
  ) {
    return this.movements.create(id, dto, actorOf(req));
  }

  @RequirePermissions(canAssets(ErpAction.DELETE))
  @AuditLog(auditAssets('DELETE_OPENING'))
  @ApiOperation({ summary: 'Xóa thẻ đầu kỳ nhập nhầm' })
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.command.removeOpening(id);
  }
}
