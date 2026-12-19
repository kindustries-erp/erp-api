import {
  BadRequestException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  OnModuleDestroy,
} from '@nestjs/common';
import {
  ExportJobRunner,
  stableStringify,
  type ExportStartResult,
} from '@/v2/core/engines/export-jobs';
import type { ExportPeriodReportDto } from '../dto/period-report-export.dto';
import { buildPeriodReportFileName } from '../helpers/period-report.file-name';
import {
  PERIOD_REPORT_TOTAL_UNITS,
  PeriodReportBuilderService,
  resolveSections,
} from './period-report-builder.service';

/** Số liệu đổi theo đồng bộ và thao tác ghi nên chỉ tái dùng file vừa tạo trong 10 phút. */
const REUSE_WINDOW_MS = 10 * 60 * 1000;
const FAILED_MESSAGE = 'Xuất báo cáo kỳ thất bại. Vui lòng thử lại.';

/** Job nền xuất báo cáo kỳ Garage V2: bọc `ExportJobRunner` quanh `PeriodReportBuilderService`. */
@Injectable()
export class PeriodReportJobsService implements OnModuleDestroy {
  private readonly logger = new Logger(PeriodReportJobsService.name);

  readonly runner = new ExportJobRunner({
    processId: 'garage-v2-period-report-xlsx-export',
    reuseWindowMs: REUSE_WINDOW_MS,
  });

  constructor(private readonly builder: PeriodReportBuilderService) {}

  onModuleDestroy(): void {
    this.runner.destroy();
  }

  start(
    branchId: string | undefined,
    dto: ExportPeriodReportDto,
    userId: string,
  ): ExportStartResult {
    const { from, to } = dto;
    if (from && to && from > to) {
      throw new BadRequestException('Từ ngày phải trước hoặc bằng đến ngày.');
    }
    // Thứ tự chuẩn, bỏ trùng: cùng tập mục luôn cho cùng fingerprint và tên file.
    const sections = resolveSections(dto.reportSections);
    return this.runner.start({
      userId,
      fingerprint: stableStringify({
        branchId: branchId ?? '',
        from: from ?? '',
        to: to ?? '',
        sections,
      }),
      fileName: buildPeriodReportFileName(sections, from, to),
      totalUnits: PERIOD_REPORT_TOTAL_UNITS,
      dateFrom: from,
      dateTo: to,
      producer: (onProgress) =>
        this.build(branchId, { from, to, sections }, onProgress),
    });
  }

  /** Runner trả `error.message` cho client: lỗi không phải HTTP chỉ ghi log, trả câu chung. */
  private async build(
    ...args: Parameters<PeriodReportBuilderService['build']>
  ): Promise<Buffer> {
    try {
      return await this.builder.build(...args);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        'Xuất báo cáo kỳ lỗi',
        error instanceof Error ? error.stack : String(error),
      );
      throw new InternalServerErrorException(FAILED_MESSAGE);
    }
  }
}
