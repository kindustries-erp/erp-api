import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Logger,
  Param,
  ParseUUIDPipe,
  Post,
  Request,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import {
  EinvoiceOriginalPdfDownloadResponseDto,
  EinvoiceOriginalPdfLookupInfoResponseDto,
  EinvoiceOriginalPdfManualUploadResponseDto,
} from '../dto/einvoice-original-pdf-response.dto';
import {
  EinvoiceOriginalPdfRunDto,
  EinvoiceOriginalPdfRunResponseDto,
} from '../dto/einvoice-original-pdf-run.dto';
import { withRunningRunId } from '../helpers/sync-conflict.helper';
import { EinvoiceOriginalPdfBatchService } from '../services/einvoice-original-pdf-batch.service';
import {
  EinvoiceOriginalPdfService,
  MAX_MANUAL_PDF_BYTES,
} from '../services/einvoice-original-pdf.service';
import { EinvoiceSyncRunsQuery } from '../services/einvoice-sync-runs.query';
import {
  EINVOICE_SYNC_ROUTE,
  type EinvoiceSyncRequest,
} from './einvoice-sync.route';

const READ = { resource: ErpResource.INVOICES, action: ErpAction.READ };
const UPDATE = { resource: ErpResource.INVOICES, action: ErpAction.UPDATE };

/** PDF gốc NCC: lượt tải theo kỳ (chạy nền, theo dõi qua runs/stream) và thao tác trên từng hóa đơn. */
@ApiTags('einvoice-sync-finance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller(EINVOICE_SYNC_ROUTE)
export class EinvoiceSyncOriginalPdfController {
  private readonly logger = new Logger(EinvoiceSyncOriginalPdfController.name);

  constructor(
    private readonly batch: EinvoiceOriginalPdfBatchService,
    private readonly pdf: EinvoiceOriginalPdfService,
    private readonly runs: EinvoiceSyncRunsQuery,
  ) {}

  @RequirePermissions(UPDATE)
  @ApiOperation({
    summary: 'Bắt đầu lượt tải PDF gốc theo chiều và kỳ (trả ngay runId)',
  })
  @ApiOkResponse({ type: EinvoiceOriginalPdfRunResponseDto })
  @HttpCode(200)
  @Post('original-pdf/runs')
  async startRun(
    @Body() dto: EinvoiceOriginalPdfRunDto,
    @Request() req: EinvoiceSyncRequest,
  ): Promise<EinvoiceOriginalPdfRunResponseDto> {
    const started = await withRunningRunId(
      () =>
        this.batch.start({
          direction: dto.direction,
          dateFrom: dto.dateFrom,
          dateTo: dto.dateTo,
          includeFailed: dto.includeFailed ?? false,
          runId: dto.runId,
          trigger: 'manual',
          userId: req.user?.sub ?? null,
        }),
      this.runs,
      ['original-pdf'],
      dto.direction,
    );
    started.completion.catch((err: Error) =>
      this.logger.error(`Lượt PDF gốc ${started.runId} lỗi: ${err.message}`),
    );
    return { runId: started.runId, total: started.total };
  }

  @RequirePermissions(UPDATE)
  @ApiOperation({
    summary: 'Tải PDF gốc cho một hóa đơn (giữ PDF tải tay nếu đã có)',
  })
  @ApiOkResponse({ type: EinvoiceOriginalPdfDownloadResponseDto })
  @HttpCode(200)
  @Post('original-pdf/invoices/:id/download')
  async downloadOne(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<EinvoiceOriginalPdfDownloadResponseDto> {
    const r = await this.pdf.downloadOne(id);
    return {
      invoiceId: r.invoiceId,
      invoiceNo: r.invoiceNo,
      success: r.success,
      pdfSource: r.pdfSource,
      pdfFileKey: r.pdfFileKey,
      pdfError: r.pdfError,
      pdfFailKind: r.pdfFailKind,
    };
  }

  @RequirePermissions(UPDATE)
  @ApiOperation({ summary: 'Tải lên PDF gốc tự lấy từ cổng NCC (≤10MB)' })
  @ApiConsumes('multipart/form-data')
  @ApiOkResponse({ type: EinvoiceOriginalPdfManualUploadResponseDto })
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_MANUAL_PDF_BYTES } }),
  )
  @HttpCode(200)
  @Post('original-pdf/invoices/:id/manual-upload')
  uploadManual(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<EinvoiceOriginalPdfManualUploadResponseDto> {
    if (!file?.buffer)
      throw new BadRequestException('Thiếu tệp PDF (field file)');
    return this.pdf.uploadManual(id, file.buffer);
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Thông tin tra cứu PDF gốc của hóa đơn' })
  @ApiOkResponse({ type: EinvoiceOriginalPdfLookupInfoResponseDto })
  @Get('original-pdf/invoices/:id/lookup-info')
  lookupInfo(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<EinvoiceOriginalPdfLookupInfoResponseDto> {
    return this.pdf.getLookupInfo(id);
  }
}
