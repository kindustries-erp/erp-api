import {
  BadRequestException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  OnModuleDestroy,
} from '@nestjs/common';

import { parseListFilterPayload } from '@/common/utils/table-query';
import {
  ExportJobRunner,
  formatExportTimestamp,
  normalizeJsonString,
  stableStringify,
  type ExportProgressReporter,
  type ExportStartResult,
} from '@/v2/core/engines/export-jobs';

import type { QueryInvoiceLinesDto } from '../dto/query-invoice-lines.dto';
import { buildInvoiceLinesWorkbook } from '../export/invoice-lines-workbook.builder';
import { toInvoiceLineItem } from '../helpers/invoice-line-item.mapper';
import {
  groupInvoiceLines,
  type InvoiceLineItemRow,
} from '../helpers/invoice-line-items.sql';
import type { InvoiceLineRow } from '../helpers/invoice-line-source.sql';
import { InvoiceLinesQueryService } from './invoice-lines-query.service';

/**
 * Vượt thì báo lọc hẹp lại, không cắt bớt. Dựng file giữ mọi ô trong bộ nhớ (30.000 dòng khoảng 300 MB heap,
 * 50.000 dòng trên 500 MB), tăng thêm thì phải chuyển sang ghi theo luồng.
 */
export const INVOICE_LINES_EXPORT_MAX_ROWS = 30_000;
const REUSE_WINDOW_MS = 10 * 60 * 1000;
const FILE_TTL_MS = 60 * 60 * 1000;
const TOTAL_UNITS = 100;
const JSON_KEYS = [
  'column_filters',
  'column_search',
  'column_operators',
  'date_ranges',
] as const;

const COLUMN_TEXT: Record<string, string> = {
  invoiceDate: 'Ngày HĐ',
  invoiceNo: 'Số HĐ',
  partner: 'Đối tác',
  taxCode: 'MST',
  taxInvoiceStatus: 'Trạng thái HĐ',
  branchIds: 'Chi nhánh',
  lineGroup: 'Loại dòng',
  itemCode: 'Mã hàng',
  description: 'Diễn giải',
  unit: 'ĐVT',
  quantity: 'Số lượng',
  unitPrice: 'Đơn giá',
  discountAmount: 'Chiết khấu',
  preVatAmount: 'Tiền trước thuế',
  vatRate: 'Thuế suất',
  vatAmount: 'Thuế GTGT',
  totalAmount: 'Thành tiền',
};

/** Dòng 2 của file: phạm vi, từ khóa và các cột đang lọc. */
export function describeInvoiceLinesExport(
  query: QueryInvoiceLinesDto,
): string {
  const payload = parseListFilterPayload(query);
  const columns = new Set(
    Object.values(payload).flatMap((record) => Object.keys(record ?? {})),
  );
  const filtered = [...columns].map((key) => COLUMN_TEXT[key]).filter(Boolean);
  const period = payload.dateRanges?.periodDate;
  const direction =
    query.direction === 'OUT'
      ? 'Hóa đơn bán ra'
      : query.direction === 'IN'
        ? 'Hóa đơn mua vào'
        : '';
  return [
    query.partner_tax_code && `MST đối tác: ${query.partner_tax_code.trim()}`,
    direction,
    (query.date_from || query.date_to) &&
      `Ngày HĐ: ${query.date_from ?? '…'} – ${query.date_to ?? '…'}`,
    (period?.from || period?.to) &&
      `Kỳ: ${period.from ?? '…'} – ${period.to ?? '…'}`,
    query.search?.trim() && `Tìm kiếm: ${query.search.trim()}`,
    filtered.length && `Đang lọc theo: ${filtered.join(', ')}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

function fingerprintOf(
  query: QueryInvoiceLinesDto,
  scopeBranchId?: string,
): string {
  const normalized: Record<string, unknown> = { ...query, scopeBranchId };
  for (const key of ['page', 'pageSize', 'summary_keys'])
    delete normalized[key];
  for (const key of JSON_KEYS)
    normalized[key] = normalizeJsonString(normalized[key] as string);
  return stableStringify(normalized);
}

/** Job nền xuất Excel bảng kê HHDV, dùng cùng query, bộ lọc và sắp xếp với bảng theo dòng. */
@Injectable()
export class InvoiceLinesExportJobsService implements OnModuleDestroy {
  private readonly logger = new Logger(InvoiceLinesExportJobsService.name);
  readonly runner = new ExportJobRunner({
    processId: 'invoice-lines-v2-xlsx-export',
    ttlMs: FILE_TTL_MS,
    reuseWindowMs: REUSE_WINDOW_MS,
  });

  constructor(private readonly lines: InvoiceLinesQueryService) {}

  onModuleDestroy(): void {
    this.runner.destroy();
  }

  start(
    query: QueryInvoiceLinesDto,
    userId: string,
    scopeBranchId?: string,
  ): ExportStartResult {
    const taxCode = (query.partner_tax_code ?? '').replace(/[^\w-]/g, '');
    return this.runner.start({
      userId,
      fingerprint: fingerprintOf(query, scopeBranchId),
      fileName: `Bang_ke_HHDV_${taxCode ? `${taxCode}_` : ''}${formatExportTimestamp(new Date())}.xlsx`,
      totalUnits: TOTAL_UNITS,
      dateFrom: query.date_from,
      dateTo: query.date_to,
      producer: (onProgress) =>
        this.safeBuild(query, onProgress, scopeBranchId),
    });
  }

  async build(
    query: QueryInvoiceLinesDto,
    onProgress: ExportProgressReporter = () => undefined,
    scopeBranchId?: string,
  ): Promise<Buffer> {
    onProgress(5, TOTAL_UNITS, 'Đang đếm dòng hàng...');
    const qb = this.lines.filteredQuery(query, scopeBranchId);
    const counted = await qb
      .clone()
      .select('COUNT(*)', 'total')
      .getRawOne<{ total: string }>();
    if (Number(counted?.total ?? 0) > INVOICE_LINES_EXPORT_MAX_ROWS) {
      throw new BadRequestException(
        `Quá ${INVOICE_LINES_EXPORT_MAX_ROWS.toLocaleString('vi-VN')} dòng, vui lòng lọc hẹp lại.`,
      );
    }
    onProgress(15, TOTAL_UNITS, 'Đang đọc dòng hàng...');
    const grouped = groupInvoiceLines(qb)
      .orderBy('g.total_amount', 'DESC')
      .addOrderBy('g.id', 'ASC');
    this.lines.applySort(qb, query.sort);
    const [rows, items] = await Promise.all([
      qb.getRawMany<InvoiceLineRow>(),
      grouped.getRawMany<InvoiceLineItemRow>(),
    ]);
    onProgress(60, TOTAL_UNITS, 'Đang tạo file Excel...');
    return buildInvoiceLinesWorkbook({
      items: items.map(toInvoiceLineItem),
      lines: await this.lines.toListItems(rows),
      subtitle: describeInvoiceLinesExport(query),
    });
  }

  /** Runner trả `error.message` cho client: lỗi không phải HTTP chỉ ghi log, trả câu chung. */
  private async safeBuild(
    query: QueryInvoiceLinesDto,
    onProgress: ExportProgressReporter,
    scopeBranchId?: string,
  ): Promise<Buffer> {
    try {
      return await this.build(query, onProgress, scopeBranchId);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        'Xuất Excel bảng kê HHDV lỗi',
        error instanceof Error ? error.stack : String(error),
      );
      throw new InternalServerErrorException(
        'Xuất Excel bảng kê HHDV thất bại. Vui lòng thử lại.',
      );
    }
  }
}
