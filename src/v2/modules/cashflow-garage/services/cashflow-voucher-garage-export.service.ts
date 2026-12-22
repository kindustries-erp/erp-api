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
import type { QueryCashflowVoucherGarageDto } from '../dto/query-cashflow-voucher-garage.dto';
import { buildCashflowWorkbook } from '../export/cashflow-workbook.builder';
import { CashflowVoucherGarageQueryService } from './cashflow-voucher-garage-query.service';

/** Giới hạn dòng một file; vượt thì báo lọc hẹp lại thay vì cắt im lặng. */
export const CASHFLOW_EXPORT_MAX_ROWS = 20000;
const REUSE_WINDOW_MS = 10 * 60 * 1000;
const TOTAL_UNITS = 100;
const FAILED_MESSAGE = 'Xuất Excel thất bại. Vui lòng thử lại.';
const JSON_KEYS = [
  'column_filters',
  'column_search',
  'column_operators',
  'date_ranges',
] as const;

export function cashflowExportFileName(now: Date = new Date()): string {
  return `Bang_ke_thu_chi_garage_${formatExportTimestamp(now)}.xlsx`;
}

/** Mô tả kỳ cho dòng 2 của file (dd/mm/yyyy). */
export function describeCashflowFilter(
  dto: QueryCashflowVoucherGarageDto,
): string {
  const fmt = (d?: string) =>
    d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '';
  if (dto.date_from || dto.date_to) {
    return `Kỳ: ${fmt(dto.date_from) || '…'} – ${fmt(dto.date_to) || '…'}`;
  }
  return 'Kỳ: toàn bộ';
}

function fingerprintOf(
  branchId: string | undefined,
  dto: QueryCashflowVoucherGarageDto,
): string {
  const normalized: Record<string, unknown> = { ...dto };
  delete normalized.page;
  delete normalized.pageSize;
  for (const key of JSON_KEYS) normalized[key] = normalizeJsonString(dto[key]);
  return stableStringify({ branchId: branchId ?? '', ...normalized });
}

/** Xuất Excel bảng kê thu chi garage V2 (job nền): cùng bộ lọc với bảng. */
@Injectable()
export class CashflowVoucherGarageExportService implements OnModuleDestroy {
  private readonly logger = new Logger(CashflowVoucherGarageExportService.name);

  readonly runner = new ExportJobRunner({
    processId: 'garage-v2-cashflow-xlsx-export',
    reuseWindowMs: REUSE_WINDOW_MS,
  });

  constructor(private readonly query: CashflowVoucherGarageQueryService) {}

  onModuleDestroy(): void {
    this.runner.destroy();
  }

  start(
    branchId: string | undefined,
    dto: QueryCashflowVoucherGarageDto,
    userId: string,
  ): ExportStartResult {
    return this.runner.start({
      userId,
      fingerprint: fingerprintOf(branchId, dto),
      fileName: cashflowExportFileName(),
      totalUnits: TOTAL_UNITS,
      producer: async (onProgress) => {
        onProgress(5, TOTAL_UNITS, 'Đang truy vấn phiếu thu chi...');
        const buffer = await this.safeBuild(branchId, dto);
        onProgress(95, TOTAL_UNITS, 'Đang đóng gói file Excel...');
        return buffer;
      },
    });
  }

  async build(
    branchId: string | undefined,
    dto: QueryCashflowVoucherGarageDto,
  ): Promise<Buffer> {
    const rows = await this.query.findForExport(
      { ...dto, branchId },
      CASHFLOW_EXPORT_MAX_ROWS + 1,
    );
    if (rows.length > CASHFLOW_EXPORT_MAX_ROWS) {
      throw new BadRequestException(
        `Quá ${CASHFLOW_EXPORT_MAX_ROWS} dòng, vui lòng lọc hẹp lại.`,
      );
    }
    return buildCashflowWorkbook(rows, {
      title: 'BẢNG KÊ THU CHI GARAGE',
      subtitle: describeCashflowFilter(dto),
    });
  }

  /** Runner trả `error.message` cho client: lỗi không phải HTTP chỉ ghi log, trả câu chung. */
  private async safeBuild(
    branchId: string | undefined,
    dto: QueryCashflowVoucherGarageDto,
  ): Promise<Buffer> {
    try {
      return await this.build(branchId, dto);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        'Xuất Excel thu chi garage lỗi',
        error instanceof Error ? error.stack : String(error),
      );
      throw new InternalServerErrorException(FAILED_MESSAGE);
    }
  }
}
