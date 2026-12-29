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
  normalizeJsonString,
  stableStringify,
  type ExportStartResult,
} from '@/v2/core/engines/export-jobs';
import type { ExportCasesDto } from '../dto/case-export.dto';
import { buildCaseExportFileName } from '../export/case-export.file-name';
import { CaseExportService } from './case-export.service';
import { CaseProfitReportExportService } from './case-profit-report-export.service';

/** Vụ việc đổi theo đồng bộ và thao tác sửa nên chỉ tái dùng file vừa tạo trong 10 phút. */
const REUSE_WINDOW_MS = 10 * 60 * 1000;
const TOTAL_UNITS = 100;
const FAILED_MESSAGE = 'Xuất Excel thất bại. Vui lòng thử lại.';

const JSON_KEYS = [
  'column_filters',
  'column_search',
  'column_operators',
  'date_ranges',
] as const;

/** Cùng điều kiện cho cùng chuỗi, không phụ thuộc thứ tự khóa JSON hay thứ tự cột đã chọn. */
function fingerprintOf(
  branchId: string | undefined,
  dto: ExportCasesDto,
): string {
  const normalized: Record<string, unknown> = {
    ...dto,
    selectedColumns: [...(dto.selectedColumns ?? [])].sort(),
  };
  for (const key of JSON_KEYS) normalized[key] = normalizeJsonString(dto[key]);
  return stableStringify({ branchId: branchId ?? '', ...normalized });
}

/** Job nền xuất Excel vụ việc v2: bọc `ExportJobRunner` quanh `CaseExportService`. */
@Injectable()
export class CaseExportJobsService implements OnModuleDestroy {
  private readonly logger = new Logger(CaseExportJobsService.name);

  readonly runner = new ExportJobRunner({
    processId: 'garage-v2-cases-xlsx-export',
    reuseWindowMs: REUSE_WINDOW_MS,
  });

  constructor(
    private readonly excel: CaseExportService,
    private readonly profit: CaseProfitReportExportService,
  ) {}

  onModuleDestroy(): void {
    this.runner.destroy();
  }

  start(
    branchId: string | undefined,
    dto: ExportCasesDto,
    userId: string,
  ): ExportStartResult {
    if (dto.template === 'profit' && dto.mode !== 'by-period') {
      throw new BadRequestException('Báo cáo lợi nhuận chỉ xuất theo kỳ.');
    }
    return this.runner.start({
      userId,
      fingerprint: fingerprintOf(branchId, dto),
      fileName: buildCaseExportFileName(dto),
      totalUnits: TOTAL_UNITS,
      dateFrom: dto.date_from,
      dateTo: dto.date_to,
      producer: async (onProgress) => {
        onProgress(5, TOTAL_UNITS, 'Đang truy vấn phiếu dịch vụ...');
        const { buffer } = await this.build(branchId, dto);
        onProgress(95, TOTAL_UNITS, 'Đang đóng gói file Excel...');
        return buffer;
      },
    });
  }

  /** Runner trả `error.message` cho client: lỗi không phải HTTP chỉ ghi log, trả câu chung. */
  private async build(branchId: string | undefined, dto: ExportCasesDto) {
    try {
      return dto.template === 'profit'
        ? await this.profit.build(branchId, dto)
        : await this.excel.build(branchId, dto);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        'Xuất Excel vụ việc lỗi',
        error instanceof Error ? error.stack : String(error),
      );
      throw new InternalServerErrorException(FAILED_MESSAGE);
    }
  }
}
