import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { nextDocumentNo } from '@/common/numbering/document-numbering';
import { ApprovalEvent } from '@/v2/modules/approval-management/entities/approval-event.entity';
import { ProcurementOrder } from '../entities/procurement-order.entity';
import { ProcurementOrderLine } from '../entities/procurement-order-line.entity';
import { ProcurementOrderAcceptance } from '../entities/procurement-order-acceptance.entity';
import {
  applyTableFilters,
  applyListSummaries,
  applyTableSort,
  findTableColumnOptions,
  parseListFilterPayload,
  parseSummaryKeys,
  resolveTableColumn,
  emptyOptionsPage,
  TableOptionsPage,
} from '@/common/utils/table-query';
import {
  SUMMARY_COLUMNS,
  TABLE_COLUMNS,
  toFilterPayload,
} from '../constants/procurement-order-table.constants';

/** Mã loại chứng từ trong nhật ký duyệt. Khớp với docType của command. */
const DOC_TYPE = 'PROCUREMENT_ORDER';

/** Tiền tố số đơn, khớp `numberPrefix` của command. */
const PROCUREMENT_ORDER_PREFIX = 'DMH';

export interface ProcurementOrderFilter {
  page: number;
  pageSize: number;
  branchId?: string;
  status?: string;
  supplierId?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  sort?: string;
  column_filters?: unknown;
  column_search?: unknown;
  column_operators?: unknown;
  date_ranges?: unknown;
  summary_keys?: string;
  deleted?: 'only';
}

@Injectable()
export class ProcurementOrderQueryService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(ProcurementOrder)
    private readonly headers: Repository<ProcurementOrder>,
    @InjectRepository(ProcurementOrderLine)
    private readonly lines: Repository<ProcurementOrderLine>,
    @InjectRepository(ProcurementOrderAcceptance)
    private readonly acceptances: Repository<ProcurementOrderAcceptance>,
    @InjectRepository(ApprovalEvent)
    private readonly events: Repository<ApprovalEvent>,
  ) {}

  /** Số liệu tổng quan cho chip tab: đơn chưa xóa của chi nhánh (hoặc toàn công ty), không theo bộ lọc bảng. */
  async stats(branchId?: string) {
    const rows: {
      status: string;
      fulfillment: string;
      payment: string;
      count: number;
      amount: string;
    }[] = await this.dataSource.query(
      `SELECT status, fulfillment_status AS fulfillment, payment_status AS payment,
              count(*)::int AS count, coalesce(sum(total_amount), 0) AS amount
         FROM proc_orders_erp
        WHERE is_deleted = false AND ($1::uuid IS NULL OR branch_id = $1::uuid)
        GROUP BY 1, 2, 3`,
      [branchId ?? null],
    );
    const by = (key: 'status' | 'fulfillment' | 'payment') =>
      rows.reduce<Record<string, number>>((acc, row) => {
        acc[row[key]] = (acc[row[key]] ?? 0) + row.count;
        return acc;
      }, {});
    return {
      total: rows.reduce((sum, row) => sum + row.count, 0),
      byStatus: by('status'),
      byFulfillmentStatus: by('fulfillment'),
      byPaymentStatus: by('payment'),
      totalAmount: rows.reduce((sum, row) => sum + Number(row.amount), 0),
    };
  }

  /** Nhật ký duyệt của một đơn mua chung, theo thứ tự thời gian. */
  async approvalEvents(id: string): Promise<ApprovalEvent[]> {
    return this.events.find({
      where: { docType: DOC_TYPE, docId: id },
      order: { createdAt: 'ASC' },
    });
  }

  async list(filter: ProcurementOrderFilter) {
    const qb = this.headers
      .createQueryBuilder('h')
      .where('h.isDeleted = :deleted', { deleted: filter.deleted === 'only' });
    if (filter.branchId) {
      qb.andWhere('h.branchId = :branchId', { branchId: filter.branchId });
    }
    if (filter.status) {
      qb.andWhere('h.status = :status', { status: filter.status });
    }
    if (filter.supplierId) {
      qb.andWhere('h.supplierId = :supplierId', {
        supplierId: filter.supplierId,
      });
    }
    if (filter.dateFrom) {
      qb.andWhere('h.orderDate >= :dateFrom', { dateFrom: filter.dateFrom });
    }
    if (filter.dateTo) {
      qb.andWhere('h.orderDate <= :dateTo', { dateTo: filter.dateTo });
    }
    if (filter.search) {
      qb.andWhere('(h.orderNo ILIKE :q OR h.supplierName ILIKE :q)', {
        q: `%${filter.search}%`,
      });
    }
    applyTableFilters(
      qb,
      parseListFilterPayload(filter),
      TABLE_COLUMNS,
      'filter',
    );
    applyTableSort(
      qb,
      filter.sort,
      TABLE_COLUMNS,
      { sql: 'h.createdAt', direction: 'DESC' },
      'h.id',
    );
    // Tổng theo summary_keys trên toàn bộ dòng khớp, nên phải gọi trước khi phân trang
    const summaries = await applyListSummaries(qb, {
      columns: SUMMARY_COLUMNS,
      keys: parseSummaryKeys(filter.summary_keys),
      page: filter.page,
      pageSize: filter.pageSize,
      tieBreaker: 'h.id',
    });
    const [rows, total] = await qb
      .skip((filter.page - 1) * filter.pageSize)
      .take(filter.pageSize)
      .getManyAndCount();
    return {
      rows,
      total,
      page: filter.page,
      pageSize: filter.pageSize,
      summaries,
    };
  }

  /** Gợi ý giá trị của một cột, áp dụng bộ lọc của các cột khác (Popover Filter V2). */
  async findColumnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    filters: unknown,
    deleted?: 'only',
    branchId?: string,
  ): Promise<TableOptionsPage> {
    const def = resolveTableColumn(TABLE_COLUMNS, column);
    if (!def) return emptyOptionsPage(page, pageSize);

    const qb = this.headers
      .createQueryBuilder('h')
      .where('h.isDeleted = :deleted', { deleted: deleted === 'only' });
    if (branchId) qb.andWhere('h.branchId = :branchId', { branchId });

    applyTableFilters(
      qb,
      toFilterPayload(filters),
      TABLE_COLUMNS,
      'col_opt',
      column,
    );
    return findTableColumnOptions(qb, def, search, page, pageSize);
  }

  /** Số đơn kế tiếp theo ngày (xem trước, chưa giữ số). */
  async nextNo(date?: string): Promise<string> {
    return this.dataSource.transaction((manager) =>
      nextDocumentNo(
        manager,
        ProcurementOrder,
        'orderNo',
        PROCUREMENT_ORDER_PREFIX,
        date,
      ),
    );
  }

  async findOne(id: string) {
    const header = await this.headers.findOne({
      where: { id, isDeleted: false },
    });
    if (!header) throw new NotFoundException('Không tìm thấy đơn mua');
    const lines = await this.lines.find({
      where: { orderId: id },
      order: { lineNo: 'ASC' },
    });
    const acceptances = await this.acceptances.find({
      where: { orderId: id },
      order: { acceptedAt: 'ASC' },
    });
    return { header, lines, acceptances };
  }
}
