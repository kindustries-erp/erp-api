import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction } from '@/v2/core/platform/rbac';
import {
  CreateAssetCategoryDto,
  QueryFixedAssetDto,
  UpdateAssetCategoryDto,
} from '../dto/fixed-asset.dto';
import { AssetCategoryService } from '../services/asset-category.service';
import {
  actorOf,
  auditAssets,
  canAssets,
  type RequestWithUser,
} from './controller.helpers';

/**
 * Nhóm tài sản, dùng chung toàn công ty. Tài khoản giới hạn chi nhánh chỉ đọc được:
 * route ghi không gắn `@BranchScoped` nên guard từ chối.
 */
@ApiTags('fixed_assets')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/fixed-assets-finance/categories')
export class AssetCategoriesController {
  constructor(private readonly service: AssetCategoryService) {}

  @RequirePermissions(canAssets(ErpAction.READ))
  @ApiOperation({ summary: 'Danh sách nhóm tài sản' })
  @BranchScoped()
  @Get()
  findAll(@Query() query: QueryFixedAssetDto) {
    return this.service.findAll(query.assetClass);
  }

  @RequirePermissions(canAssets(ErpAction.CREATE))
  @AuditLog(auditAssets('CREATE_CATEGORY'))
  @ApiOperation({ summary: 'Thêm nhóm tài sản' })
  @Post()
  create(@Body() dto: CreateAssetCategoryDto, @Req() req: RequestWithUser) {
    return this.service.create(dto, actorOf(req));
  }

  @RequirePermissions(canAssets(ErpAction.UPDATE))
  @AuditLog(auditAssets('UPDATE_CATEGORY'))
  @ApiOperation({ summary: 'Sửa nhóm, không đổi thẻ đã đưa vào dùng' })
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAssetCategoryDto,
  ) {
    return this.service.update(id, dto);
  }

  @RequirePermissions(canAssets(ErpAction.DELETE))
  @AuditLog(auditAssets('DELETE_CATEGORY'))
  @ApiOperation({ summary: 'Xóa mềm nhóm chưa dùng' })
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}
