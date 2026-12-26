import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { xlsxImportUploadOptions } from '@/v2/core/engines/xlsx';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction } from '@/v2/core/platform/rbac';
import { ImportOpeningQueryDto } from '../dto/import-opening.dto';
import { CreateOpeningAssetDto } from '../dto/fixed-asset.dto';
import { FixedAssetQueryService } from '../services/fixed-asset-query.service';
import { OpeningAssetService } from '../services/opening-asset.service';
import {
  actorOf,
  auditAssets,
  canAssets,
  type RequestWithUser,
  sendXlsx,
} from './controller.helpers';

/** Số đầu kỳ tới 31/12/2026: nhập từng món hoặc bằng Excel. */
@ApiTags('fixed_assets')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped()
@Controller('api/v2/fixed-assets-finance/opening')
export class OpeningAssetsController {
  constructor(
    private readonly service: OpeningAssetService,
    private readonly query: FixedAssetQueryService,
  ) {}

  @RequirePermissions(canAssets(ErpAction.CREATE))
  @AuditLog(auditAssets('CREATE_OPENING'))
  @ApiOperation({ summary: 'Nhập một tài sản đầu kỳ' })
  @Post()
  async create(
    @Body() dto: CreateOpeningAssetDto,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    const id = await this.service.create(dto, branchId, actorOf(req));
    return this.query.findOne(id);
  }

  @RequirePermissions(canAssets(ErpAction.READ))
  @ApiOperation({ summary: 'Tải file mẫu đầu kỳ' })
  @Get('template')
  async template(@Res() res: Response): Promise<void> {
    sendXlsx(
      res,
      await this.service.buildTemplate(),
      'Mau_dau_ky_tai_san.xlsx',
    );
  }

  @RequirePermissions(canAssets(ErpAction.CREATE))
  @AuditLog(auditAssets('IMPORT_OPENING'))
  @ApiOperation({
    summary: 'Nhập đầu kỳ bằng Excel; dryRun=true chỉ kiểm tra',
  })
  @ApiConsumes('multipart/form-data')
  @Post('import')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', xlsxImportUploadOptions()))
  async import(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Query() query: ImportOpeningQueryDto,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    if (!file) throw new BadRequestException('Vui lòng chọn file');
    const outcome = await this.service.run(file, {
      dryRun: query.dryRun ?? false,
      ctx: { actorId: actorOf(req), branchId },
    });
    return 'result' in outcome
      ? { ...outcome.preview, result: outcome.result }
      : outcome;
  }
}
