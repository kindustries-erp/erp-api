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
  formatExportTimestamp,
  normalizeJsonString,
  stableStringify,
  type ExportStartResult,
} from '@/v2/core/engines/export-jobs';
import type { QueryOperatingExpenseGarageDto } from '../dto/query-operating-expense-garage.dto';
import { buildOpexWorkbook } from '../export/opex-workbook.builder';
import { toOperatingExpenseGarageResponse } from '../helpers/operating-expense-garage.mapper';
import { OperatingExpenseGarageQueryService } from './operating-expense-garage-query.service';

/** Giới hạn dòng một file; vượt thì báo lọc hẹp lại thay vì cắt im lặng. */
export const OPEX_EXPORT_MAX_ROWS = 20000;
const REUSE_WINDOW_MS = 10 * 60 * 1000;
const TOTAL_UNITS = 100;
const FAILED_MESSAGE = 'Xuất Excel thất bại. Vui lòng thử lại.';
const JSON_KEYS = [
  'column_filters',
  'column_search',
  'column_operators',
  'date_ranges',
] as const;

export function opexExportFileName(now: Date = new Date()): string {
  return `Bang_ke_chi_phi_van_hanh_garage_${formatExportTimestamp(now)}.xlsx`;
}

/** Mô tả khoảng kỳ cho dòng 2 của file. */
export function describeOpexFilter(
  dto: QueryOperatingExpenseGarageDto,
): string {
  const fmt = (p?: string) => (p ? `${p.slice(5, 7)}/${p.slice(0, 4)}` : '');
  if (dto.periodFrom || dto.periodTo) {
    return `Kỳ: ${fmt(dto.periodFrom) || '…'} – ${fmt(dto.periodTo) || '…'}`;
  }
  return 'Kỳ: toàn bộ';
}

function fingerprintOf(
  branchId: string | undefined,
  dto: QueryOperatingExpenseGarageDto,
): string {
  const normalized: Record<string, unknown> = { ...dto };
  delete normalized.page;
  delete normalized.pageSize;
  for (const key of JSON_KEYS) normalized[key] = normalizeJsonString(dto[key]);
  return stableStringify({ branchId: branchId ?? '', ...normalized });
}

/** Xuất Excel bảng kê opex garage V2 (job nền): cùng bộ lọc với bảng. */
@Injectable()
export class OperatingExpenseGarageExportService implements OnModuleDestroy {
  private readonly logger = new Logger(
    OperatingExpenseGarageExportService.name,
  );

  readonly runner = new ExportJobRunner({
    processId: 'garage-v2-opex-xlsx-export',
    reuseWindowMs: REUSE_WINDOW_MS,
  });

  constructor(private readonly query: OperatingExpenseGarageQueryService) {}

  onModuleDestroy(): void {
    this.runner.destroy();
  }

  start(
    branchId: string | undefined,
    dto: QueryOperatingExpenseGarageDto,
    userId: string,
  ): ExportStartResult {
    return this.runner.start({
      userId,
      fingerprint: fingerprintOf(branchId, dto),
      fileName: opexExportFileName(),
      totalUnits: TOTAL_UNITS,
      producer: async (onProgress) => {
        onProgress(5, TOTAL_UNITS, 'Đang truy vấn chi phí...');
        const buffer = await this.safeBuild(branchId, dto);
        onProgress(95, TOTAL_UNITS, 'Đang đóng gói file Excel...');
        return buffer;
      },
    });
  }

  async build(
    branchId: string | undefined,
    dto: QueryOperatingExpenseGarageDto,
  ): Promise<Buffer> {
    const items = await this.query.findForExport(
      dto,
      branchId,
      OPEX_EXPORT_MAX_ROWS + 1,
    );
    if (items.length > OPEX_EXPORT_MAX_ROWS) {
      throw new BadRequestException(
        `Quá ${OPEX_EXPORT_MAX_ROWS} dòng, vui lòng lọc hẹp lại.`,
      );
    }
    const branches = await this.query.findBranches(items);
    return buildOpexWorkbook(
      items.map((item) => toOperatingExpenseGarageResponse(item, branches)),
      {
        title: 'BẢNG KÊ CHI PHÍ VẬN HÀNH GARAGE',
        subtitle: describeOpexFilter(dto),
      },
    );
  }

  /** Runner trả `error.message` cho client: lỗi không phải HTTP chỉ ghi log, trả câu chung. */
  private async safeBuild(
    branchId: string | undefined,
    dto: QueryOperatingExpenseGarageDto,
  ): Promise<Buffer> {
    try {
      return await this.build(branchId, dto);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        'Xuất Excel opex garage lỗi',
        error instanceof Error ? error.stack : String(error),
      );
      throw new InternalServerErrorException(FAILED_MESSAGE);
    }
  }
}
