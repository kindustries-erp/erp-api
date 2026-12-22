import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Put,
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
import { CasesGarageService } from '../cases-garage.service';
import { UpdateCaseConfigDto } from '../dto/case-config-write.dto';
import {
  CaseServiceLineDto,
  UpdateServicePartsCostDto,
} from '../dto/case-service-line.dto';
import { UpdateCaseProgressDto } from '../dto/case-progress.dto';
import {
  CreateCaseDto,
  NextCaseCodeQueryDto,
  RevertFieldsDto,
  UpdateCaseDto,
  UpdateCaseStatusDto,
} from '../dto/case-write.dto';

const perm = (action: ErpAction) => ({ resource: ErpResource.GARAGE, action });

interface RequestWithUser {
  user?: { sub?: string };
}

/** Interceptor audit v2 đọc hai ảnh chụp này từ request. */
interface AuditedRequest {
  beforeSnapshot?: Record<string, unknown>;
  afterSnapshot?: Record<string, unknown>;
}

/**
 * Lệnh ghi vụ việc v2. Khai báo TRƯỚC `CasesGarageController` trong module để route tĩnh
 * (`next-code`) không bị `GET :id` nuốt. Response: `{ message, data }`.
 */
@ApiTags('cases-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cases-garage')
export class CasesGarageCommandsController {
  constructor(private readonly service: CasesGarageService) {}

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Xem trước mã vụ việc kế tiếp (xe nhập tay)' })
  @Get('next-code')
  nextCode(@Query() query: NextCaseCodeQueryDto) {
    return this.service.nextCode(query);
  }

  @RequirePermissions(perm(ErpAction.CREATE))
  @ApiOperation({ summary: 'Tạo vụ việc nhập tay (origin NATIVE)' })
  @Post()
  create(
    @Body() dto: CreateCaseDto,
    @CurrentBranchId() branch: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.service.create(branch, dto, req.user?.sub ?? '');
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @AuditLog({ module: 'cases-garage', entityType: 'GARAGE_CASE' })
  @ApiOperation({
    summary:
      'Sửa vụ việc. Xe sync: field KGara sửa đè ở v2; field ERP ghi cả sang V1',
  })
  @Patch(':id')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateCaseDto,
    @CurrentBranchId() branch: string | undefined,
    @Req() req: AuditedRequest,
  ) {
    // Chỉ gắn ảnh chụp trước; ảnh sau để interceptor lấy cả body.
    return this.service.update(branch, id, dto, (change) => {
      req.beforeSnapshot = change.before;
    });
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @AuditLog({
    module: 'cases-garage',
    actionType: 'UPDATE_CONFIG',
    entityType: 'GARAGE_CASE',
  })
  @ApiOperation({
    summary:
      'Cấu hình ERP: phân loại, cờ loại trừ, ghi chú, thuộc tính tùy chỉnh',
  })
  @Patch(':id/config')
  updateConfig(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateCaseConfigDto,
    @CurrentBranchId() branch: string | undefined,
    @Req() req: AuditedRequest,
  ) {
    return this.service.updateConfig(branch, id, dto, (change) => {
      req.beforeSnapshot = change.before;
      req.afterSnapshot = change.after;
    });
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @ApiOperation({
    summary:
      'Cập nhật tiến độ xe: KTV, công đoạn, %, ngày hẹn xong (cả xe sync)',
  })
  @Patch(':id/progress')
  progress(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateCaseProgressDto,
    @CurrentBranchId() branch: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.service.updateProgress(branch, id, dto, req.user?.sub ?? '');
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @ApiOperation({
    summary: 'Về giá trị KGara cho các field đã sửa đè (header)',
  })
  @Post(':id/revert')
  revert(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: RevertFieldsDto,
    @CurrentBranchId() branch: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.service.revertCase(branch, id, dto.fields, req.user?.sub ?? '');
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @ApiOperation({
    summary:
      'Về giá trị KGara cho dòng hạng mục (khóa `_deleted` khôi phục dòng đã xóa)',
  })
  @Post(':id/services/:lineId/revert')
  revertLine(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('lineId', new ParseUUIDPipe()) lineId: string,
    @Body() dto: RevertFieldsDto,
    @CurrentBranchId() branch: string | undefined,
  ) {
    return this.service.revertLine(branch, id, lineId, dto.fields);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Đổi trạng thái vụ việc (xe sync: ghi đè ở v2)' })
  @Patch(':id/status')
  status(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateCaseStatusDto,
    @CurrentBranchId() branch: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.service.updateStatus(
      branch,
      id,
      dto.status,
      req.user?.sub ?? '',
      dto.completionNote,
    );
  }

  @RequirePermissions(perm(ErpAction.DELETE))
  @ApiOperation({ summary: 'Xóa mềm vụ việc' })
  @Delete(':id')
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentBranchId() branch: string | undefined,
  ) {
    return this.service.remove(branch, id);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Thêm dòng hạng mục' })
  @Post(':id/services')
  addLine(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CaseServiceLineDto,
    @CurrentBranchId() branch: string | undefined,
  ) {
    return this.service.addLine(branch, id, dto);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Thay dòng hạng mục (dòng sync: sửa đè ở v2)' })
  @Put(':id/services/:lineId')
  replaceLine(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('lineId', new ParseUUIDPipe()) lineId: string,
    @Body() dto: CaseServiceLineDto,
    @CurrentBranchId() branch: string | undefined,
  ) {
    return this.service.replaceLine(branch, id, lineId, dto);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Sửa giá vốn phụ tùng của dòng (cả xe sync)' })
  @Patch(':id/services/:lineId/parts-cost')
  partsCost(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('lineId', new ParseUUIDPipe()) lineId: string,
    @Body() dto: UpdateServicePartsCostDto,
    @CurrentBranchId() branch: string | undefined,
  ) {
    return this.service.updatePartsCost(branch, id, lineId, dto.partsCost);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Xóa dòng hạng mục (dòng sync: đánh dấu xóa ở v2)' })
  @Delete(':id/services/:lineId')
  removeLine(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('lineId', new ParseUUIDPipe()) lineId: string,
    @CurrentBranchId() branch: string | undefined,
  ) {
    return this.service.removeLine(branch, id, lineId);
  }
}
