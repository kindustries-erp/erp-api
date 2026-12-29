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
import { DEBT_QUERY_MAX_PAGE_SIZE } from '@/v2/core/flows/debts';
import type { DebtGroupRow } from '../dto/debt-group-row.dto';
import type { QueryGarageDebtDto } from '../dto/query-garage-debt.dto';
import {
  buildDebtGroupWorkbook,
  type DebtSheetInput,
} from '../export/debt-group-workbook.builder';
import type { DebtDirection, DebtGroupBy } from '../helpers/debt-group.sql';
import { CustomerDebtQueryService } from './customer-debt-query.service';
import type { DebtGroupQueryService } from './debt-group-query.service';
import { SupplierDebtQueryService } from './supplier-debt-query.service';

export const DEBTS_EXPORT_KINDS = ['customers', 'suppliers', 'all'] as const;
export type DebtExportKind = (typeof DEBTS_EXPORT_KINDS)[number];

/** Giới hạn dòng mỗi sheet; vượt thì báo lọc hẹp lại thay vì cắt im lặng. */
export const DEBT_EXPORT_MAX_ROWS = 20000;
/** Công nợ đổi theo ngày/đồng bộ nên chỉ tái dùng file vừa tạo trong 10 phút. */
const REUSE_WINDOW_MS = 10 * 60 * 1000;
const TOTAL_UNITS = 100;
const FAILED_MESSAGE = 'Xuất Excel công nợ thất bại. Vui lòng thử lại.';
const JSON_KEYS = [
  'column_filters',
  'column_search',
  'column_operators',
  'date_ranges',
] as const;

const PROCESS_IDS: Record<DebtExportKind, string> = {
  all: 'garage-v2-all-debts-xlsx-export',
  customers: 'garage-v2-customers-debt-xlsx-export',
  suppliers: 'garage-v2-suppliers-debt-xlsx-export',
};
const KIND_DIRECTIONS: Record<DebtExportKind, DebtDirection[]> = {
  customers: ['RECEIVABLE'],
  suppliers: ['PAYABLE'],
  all: ['RECEIVABLE', 'PAYABLE'],
};
const FILE_PREFIX: Record<DebtExportKind, string> = {
  customers: 'Cong_no_phai_thu_garage',
  suppliers: 'Cong_no_phai_tra_garage',
  all: 'Cong_no_garage',
};
const GROUP_TEXT: Record<DebtGroupBy, string> = {
  vehicle: 'theo xe',
  customer: 'theo khách hàng',
  party: 'theo đối tượng',
  month: 'theo tháng',
};

/** Phải trả không gộp theo tháng: xuất "Cả hai" khi đang xem theo tháng thì phải trả gộp theo xe. */
const exportGroupBy = (
  direction: DebtDirection,
  groupBy: DebtGroupBy = 'vehicle',
): DebtGroupBy =>
  direction === 'PAYABLE' && groupBy === 'month' ? 'vehicle' : groupBy;

export function debtExportFileName(
  kind: DebtExportKind,
  now: Date = new Date(),
): string {
  return `${FILE_PREFIX[kind]}_${formatExportTimestamp(now)}.xlsx`;
}

/** Mô tả cách gộp và khoảng ngày cho dòng 2 của file. */
export function describeDebtExport(dto: QueryGarageDebtDto): string {
  const range =
    dto.date_from || dto.date_to
      ? `${dto.date_from ?? '…'} – ${dto.date_to ?? '…'}`
      : 'từ mốc theo dõi';
  const scope = dto.scope === 'all' ? 'tất cả' : 'còn nợ';
  return `Gộp ${GROUP_TEXT[dto.groupBy ?? 'vehicle']} · Ngày tính nợ: ${range} · Phạm vi: ${scope}`;
}

/**
 * Job nền xuất Excel công nợ garage V2, đọc sổ nợ qua chính service danh sách (cùng bộ lọc, sắp xếp,
 * `groupBy`; mặc định theo xe). Mỗi loại có runner riêng; fingerprint gồm chi nhánh ERP.
 */
@Injectable()
export class DebtsExportJobsService implements OnModuleDestroy {
  private readonly logger = new Logger(DebtsExportJobsService.name);
  private readonly runners = Object.fromEntries(
    DEBTS_EXPORT_KINDS.map((kind) => [
      kind,
      new ExportJobRunner({
        processId: PROCESS_IDS[kind],
        reuseWindowMs: REUSE_WINDOW_MS,
      }),
    ]),
  ) as Record<DebtExportKind, ExportJobRunner>;

  constructor(
    private readonly customers: CustomerDebtQueryService,
    private readonly suppliers: SupplierDebtQueryService,
  ) {}

  onModuleDestroy(): void {
    Object.values(this.runners).forEach((runner) => runner.destroy());
  }

  runner(kind: DebtExportKind): ExportJobRunner {
    return this.runners[kind];
  }

  start(
    kind: DebtExportKind,
    dto: QueryGarageDebtDto,
    branchId: string | undefined,
    userId: string,
    withInvoices = false,
  ): ExportStartResult {
    if (!userId) throw new BadRequestException('Thiếu người dùng đăng nhập.');
    return this.runners[kind].start({
      userId,
      fingerprint: fingerprintOf(kind, branchId, dto, withInvoices),
      fileName: debtExportFileName(kind),
      totalUnits: TOTAL_UNITS,
      dateFrom: dto.date_from,
      dateTo: dto.date_to,
      producer: async (onProgress) => {
        onProgress(5, TOTAL_UNITS, 'Đang truy vấn công nợ...');
        const buffer = await this.safeBuild(kind, dto, branchId, withInvoices);
        onProgress(95, TOTAL_UNITS, 'Đang đóng gói file Excel...');
        return buffer;
      },
    });
  }

  async build(
    kind: DebtExportKind,
    dto: QueryGarageDebtDto,
    branchId: string | undefined,
    withInvoices = false,
  ): Promise<Buffer> {
    const sheets: DebtSheetInput[] = [];
    for (const direction of KIND_DIRECTIONS[kind]) {
      const service =
        direction === 'RECEIVABLE' ? this.customers : this.suppliers;
      const groupBy = exportGroupBy(direction, dto.groupBy);
      const sheetDto = { ...dto, groupBy };
      const rows = await this.fetchAll(
        service,
        sheetDto,
        branchId,
        withInvoices,
      );
      const subtitle = describeDebtExport(sheetDto);
      sheets.push({ direction, groupBy, rows, subtitle, withInvoices });
    }
    return buildDebtGroupWorkbook(sheets);
  }

  /** Đọc hết các trang (trang tối đa của lõi), dừng khi quá giới hạn dòng. */
  private async fetchAll(
    service: DebtGroupQueryService,
    dto: QueryGarageDebtDto,
    branchId: string | undefined,
    withInvoices: boolean,
  ): Promise<DebtGroupRow[]> {
    const rows: DebtGroupRow[] = [];
    for (let page = 1; ; page++) {
      const res = await service.findPage({
        ...dto,
        summary_keys: undefined,
        page,
        pageSize: DEBT_QUERY_MAX_PAGE_SIZE,
        branchId,
        withInvoices,
        from: dto.date_from,
        to: dto.date_to,
      });
      if (res.pagination.total > DEBT_EXPORT_MAX_ROWS) {
        throw new BadRequestException(
          `Quá ${DEBT_EXPORT_MAX_ROWS} dòng, vui lòng lọc hẹp lại.`,
        );
      }
      rows.push(...res.items);
      if (res.items.length === 0 || rows.length >= res.pagination.total) {
        return rows;
      }
    }
  }

  /** Runner trả `error.message` cho client: lỗi không phải HTTP chỉ ghi log, trả câu chung. */
  private async safeBuild(
    kind: DebtExportKind,
    dto: QueryGarageDebtDto,
    branchId: string | undefined,
    withInvoices = false,
  ): Promise<Buffer> {
    try {
      return await this.build(kind, dto, branchId, withInvoices);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        'Xuất Excel công nợ garage lỗi',
        error instanceof Error ? error.stack : String(error),
      );
      throw new InternalServerErrorException(FAILED_MESSAGE);
    }
  }
}

function fingerprintOf(
  kind: DebtExportKind,
  branchId: string | undefined,
  dto: QueryGarageDebtDto,
  withInvoices: boolean,
): string {
  const normalized: Record<string, unknown> = { ...dto };
  delete normalized.page;
  delete normalized.pageSize;
  delete normalized.summary_keys;
  for (const key of JSON_KEYS) {
    normalized[key] = normalizeJsonString(
      (dto as Record<string, unknown>)[key] as string | undefined,
    );
  }
  normalized.groupBy = dto.groupBy ?? 'vehicle';
  return stableStringify({
    kind,
    branchId: branchId ?? '',
    ...normalized,
    withInvoices,
  });
}
