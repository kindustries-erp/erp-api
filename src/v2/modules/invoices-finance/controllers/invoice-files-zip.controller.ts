import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Post,
  Request,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import {
  InvoiceFilesZipDto,
  InvoiceFilesZipPreviewDto,
} from '../dto/invoice-files-zip.dto';
import { InvoiceFilesZipService } from '../services/invoice-files-zip.service';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';

const READ_INVOICE = { resource: ErpResource.INVOICES, action: ErpAction.READ };

/** Tải PDF/XML của nhiều hóa đơn thành một file ZIP. */
@ApiTags('invoices')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped()
@Controller('api/v2/invoices/files/zip')
export class InvoiceFilesZipController {
  constructor(private readonly zip: InvoiceFilesZipService) {}

  @RequirePermissions(READ_INVOICE)
  @ApiOperation({ summary: 'Đếm hóa đơn và file trước khi tải' })
  @ApiOkResponse({ type: InvoiceFilesZipPreviewDto })
  @HttpCode(200)
  @Post('preview')
  preview(
    @Body() dto: InvoiceFilesZipDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.zip.preview(dto, branchId);
  }

  @RequirePermissions(READ_INVOICE)
  @ApiOperation({ summary: 'Tải ZIP (gửi theo luồng)' })
  @HttpCode(200)
  @Post()
  async download(
    @Body() dto: InvoiceFilesZipDto,
    @Request() req: { user?: { sub?: string } },
    @CurrentBranchId() branchId: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const userId = req.user?.sub;
    if (!userId) throw new BadRequestException('Thiếu người dùng đăng nhập.');
    await this.zip.runExclusive(userId, async () => {
      const plan = await this.zip.prepare(dto, branchId);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="hoa-don.zip"',
      );
      // Proxy không gom cả file rồi mới gửi.
      res.setHeader('X-Accel-Buffering', 'no');
      await this.zip.write(plan, res);
    });
  }
}
