import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, In, Repository } from 'typeorm';
import { GarageProcurementOrder } from '@/v2/modules/procurement-orders-garage/entities/procurement-order.entity';
import { fillSupplierNames } from '@/v2/modules/procurement-orders-garage/helpers/garage-supplier.helper';
import {
  findReverseBlockedReason,
  hasConfirmedNoInvoice,
  NO_INVOICE_CONFIRMED_MESSAGE,
} from '@/v2/modules/procurement-process-garage/helpers/garage-receipt-process.helper';
import {
  readReceiptInvoiceStates,
  type ReceiptLineInvoiceInfo,
} from '@/v2/modules/goods-receipt-invoices-garage/helpers/receipt-invoice-states.reader';
import { GarageGoodsReceipt } from '../entities/garage-goods-receipt.entity';
import { QueryGarageGoodsReceiptDto } from '../dto/query-garage-goods-receipt.dto';
import { applyMultiKeywordMultiFieldFilter } from '@/common/utils/query-builder.util';
import {
  applyDateBounds,
  applyTableFilters,
  applyListSummaries,
  applyTableSort,
  findTableColumnOptions,
  parseFilterRecord,
  parseSummaryKeys,
  resolveTableColumn,
  SummaryMetric,
  TableColumnMap,
  TableDateRange,
  TableFilterPayload,
  TableOperatorFilter,
  emptyOptionsPage,
  TableOptionsPage,
} from '@/common/utils/table-query';

/** Cột lọc, sắp xếp và tổng (whitelist, không nhận biểu thức từ client). */
const TABLE_COLUMNS: TableColumnMap = {
  createdAt: { sql: 'e.createdAt', type: 'date' },
  created_at: { sql: 'e.createdAt', type: 'date' },
  receiptNo: { sql: 'e.receiptNo', type: 'text' },
  receipt_no: { sql: 'e.receiptNo', type: 'text' },
  receiptDate: { sql: 'e.receiptDate', type: 'date' },
  receipt_date: { sql: 'e.receiptDate', type: 'date' },
  supplierName: { sql: 'e.supplierName', type: 'text' },
  supplier_name: { sql: 'e.supplierName', type: 'text' },
  branchName: { sql: 'e.branchName', type: 'text' },
  branch_name: { sql: 'e.branchName', type: 'text' },
  totalAmount: { sql: 'e.totalAmount', type: 'number' },
  total_amount: { sql: 'e.totalAmount', type: 'number' },
  status: { sql: 'e.status', type: 'status' },
  paymentStatus: { sql: 'e.paymentStatus', type: 'status' },
  payment_status: { sql: 'e.paymentStatus', type: 'status' },
  remarks: { sql: 'e.remarks', type: 'text' },
  // Lọc phiếu theo đơn mua nguồn (lịch sử nhập kho của đơn); ép TEXT để so khớp và kiểm tra trống an toàn với uuid
  garageProcurementOrderId: {
    sql: 'CAST(e.garageProcurementOrderId AS TEXT)',
    type: 'status',
  },
  garage_procurement_order_id: {
    sql: 'CAST(e.garageProcurementOrderId AS TEXT)',
    type: 'status',
  },
};

/** Cột số được cộng vào `summaries` (tổng toàn bộ dòng khớp bộ lọc). */
const SUMMARY_COLUMNS: { key: string; sql: string }[] = [
  { key: 'totalAmount', sql: 'e.totalAmount' },
];

/** Cột dùng cho ô tìm kiếm chung (ILIKE, nhiều từ khóa cách nhau bằng dấu `;`). */
const SEARCH_COLUMNS: string[] = [
  'e.receiptNo',
  'e.supplierName',
  'e.branchName',
  'e.remarks',
];

/** Thông tin đơn mua hiển thị cùng phiếu nhập (số đơn, tổng tiền đơn). */
export interface GarageReceiptOrderSummary {
  orderNo: string;
  totalAmount: number;
  /** Tiền hàng đặt trên đơn, không gồm dòng dịch vụ và chi phí. */
  goodsAmount: number;
  /** Tiền hàng đã nhập kho theo đơn, tính theo giá đơn. */
  receivedAmount: number;
  /** Đơn đã chọn nhà cung cấp từ danh mục (không phải chỉ gõ tên). */
  supplierPicked: boolean;
}

export interface GarageGoodsReceiptPageResult {
  items: GarageGoodsReceipt[];
  total: number;
  page: number;
  pageSize: number;
  summaries: Record<string, SummaryMetric | null>;
}

const ORDER_GOODS_SQL = `
  SELECT order_id AS id,
         round(sum(qty_ordered * coalesce(unit_price, 0)), 2) AS ordered,
         round(sum(qty_fulfilled * coalesce(unit_price, 0)), 2) AS received
    FROM proc_order_lines_garage
   WHERE order_id = ANY($1::uuid[]) AND line_type = 'GOODS'
   GROUP BY order_id`;

/** Đọc dữ liệu: lọc, sắp xếp, phân trang, gợi ý giá trị cột và tổng. Chỉ đọc các dòng chưa xóa mềm. */
@Injectable()
export class GarageGoodsReceiptQueryService {
  constructor(
    @InjectRepository(GarageGoodsReceipt)
    private readonly repo: Repository<GarageGoodsReceipt>,
  ) {}

  /** Số đơn và tổng tiền của các đơn mua được phiếu nhập tham chiếu (một truy vấn cho cả trang). */
  async findOrderSummaries(
    orderIds: string[],
    manager: EntityManager = this.repo.manager,
  ): Promise<Map<string, GarageReceiptOrderSummary>> {
    const ids = [...new Set(orderIds.filter(Boolean))];
    const result = new Map<string, GarageReceiptOrderSummary>();
    if (ids.length === 0) return result;
    const orders = await manager.getRepository(GarageProcurementOrder).find({
      where: { id: In(ids) },
      select: { id: true, orderNo: true, totalAmount: true, supplierId: true },
    });
    const goods: { id: string; ordered: string; received: string }[] =
      await manager.query(ORDER_GOODS_SQL, [ids]);
    const goodsOf = new Map(goods.map((row) => [row.id, row]));
    for (const o of orders) {
      result.set(o.id, {
        orderNo: o.orderNo,
        totalAmount: Number(o.totalAmount || 0),
        goodsAmount: Number(goodsOf.get(o.id)?.ordered ?? 0),
        receivedAmount: Number(goodsOf.get(o.id)?.received ?? 0),
        supplierPicked: !!o.supplierId,
      });
    }
    return result;
  }

  async findAll(
    query: QueryGarageGoodsReceiptDto,
  ): Promise<GarageGoodsReceiptPageResult> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.max(1, Math.min(200, Number(query.pageSize) || 20));
    const qb = this.baseQuery();

    const keyword = query.search?.trim();
    if (keyword && SEARCH_COLUMNS.length > 0) {
      applyMultiKeywordMultiFieldFilter(
        qb,
        SEARCH_COLUMNS,
        keyword,
        'global_search',
      );
    }

    applyTableFilters(qb, this.readFilters(query), TABLE_COLUMNS, 'filter');
    applyDateBounds(
      qb,
      'e.createdAt',
      query.date_from,
      query.date_to,
      'legacy',
    );
    applyTableSort(
      qb,
      query.sort,
      TABLE_COLUMNS,
      { sql: 'e.createdAt', direction: 'DESC' },
      'e.id',
    );

    // Tổng theo summary_keys trên toàn bộ dòng khớp, nên phải gọi trước khi phân trang
    const summaries = await applyListSummaries(qb, {
      columns: SUMMARY_COLUMNS,
      keys: parseSummaryKeys(query.summary_keys),
      page,
      pageSize,
      tieBreaker: 'e.id',
    });

    const [items, total] = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    return { items, total, page, pageSize, summaries };
  }

  /** Gợi ý giá trị của một cột, áp dụng bộ lọc của các cột khác. */
  async findColumnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    filters: unknown,
  ): Promise<TableOptionsPage> {
    const def = resolveTableColumn(TABLE_COLUMNS, column);
    if (!def) return emptyOptionsPage(page, pageSize);

    const qb = this.baseQuery();
    applyTableFilters(
      qb,
      this.toPayload(filters),
      TABLE_COLUMNS,
      'col_opt',
      column,
    );
    return findTableColumnOptions(qb, def, search, page, pageSize);
  }

  /** Phiếu có mã nhà cung cấp mà thiếu tên thì lấy tên từ danh mục. */
  fillSupplierNames(
    rows: GarageGoodsReceipt[],
    manager: EntityManager = this.repo.manager,
  ): Promise<void> {
    return fillSupplierNames(manager, rows);
  }

  /** Trạng thái hóa đơn từng dòng, gom theo phiếu. */
  findInvoiceStates(
    receiptIds: string[],
    manager: EntityManager = this.repo.manager,
  ): Promise<Map<string, ReceiptLineInvoiceInfo[]>> {
    return readReceiptInvoiceStates(manager, receiptIds);
  }

  /** Lý do không hoàn nhập được phiếu đã ghi sổ; null khi hàng chưa dùng hoặc phiếu chưa POSTED. */
  async findReverseBlockedReason(
    entity: GarageGoodsReceipt,
    manager: EntityManager = this.repo.manager,
  ): Promise<string | null> {
    if (entity.status !== 'POSTED') return null;
    if (await hasConfirmedNoInvoice(manager, entity.id)) {
      return NO_INVOICE_CONFIRMED_MESSAGE;
    }
    return findReverseBlockedReason(manager, entity, entity.lines ?? []);
  }

  findById(id: string): Promise<GarageGoodsReceipt | null> {
    return this.repo.findOne({
      where: { id, isDeleted: false },
      relations: ['lines'],
      order: { lines: { lineNo: 'ASC' } } as any,
    });
  }

  private baseQuery() {
    return this.repo
      .createQueryBuilder('e')
      .where('e.isDeleted = :isDeleted', { isDeleted: false });
  }

  private readFilters(query: QueryGarageGoodsReceiptDto): TableFilterPayload {
    return {
      columnFilters: parseFilterRecord<Record<string, string[]>>(
        query.column_filters,
      ),
      columnSearch: parseFilterRecord<Record<string, string>>(
        query.column_search,
      ),
      columnOperators: parseFilterRecord<Record<string, TableOperatorFilter>>(
        query.column_operators,
      ),
      dateRanges: parseFilterRecord<Record<string, TableDateRange>>(
        query.date_ranges,
      ),
    };
  }

  /** Nhận cả payload đầy đủ lẫn dạng rút gọn `{ cột: [giá trị] }` từ bảng V2. */
  private toPayload(raw: unknown): TableFilterPayload {
    const parsed = parseFilterRecord<
      TableFilterPayload & Record<string, unknown>
    >(raw);
    if (!parsed) return {};
    const hasEnvelope = [
      'columnFilters',
      'columnSearch',
      'columnOperators',
      'dateRanges',
    ].some((key) => key in parsed);
    return hasEnvelope
      ? parsed
      : { columnFilters: parsed as Record<string, string[]> };
  }
}
