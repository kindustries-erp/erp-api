import { BadRequestException } from '@nestjs/common';
import {
  DataSource,
  type EntityTarget,
  type ObjectLiteral,
  SelectQueryBuilder,
} from 'typeorm';
import { buildPagination } from '@/common/utils/paginated-result';
import { applyTableFilters } from '@/common/utils/table-query/table-query.filters';
import {
  parseListFilterPayload,
  type TableColumnMap,
  type TableFilterPayload,
} from '@/common/utils/table-query/table-query.parse';
import type {
  StockLedgerConfig,
  StockLedgerItemCatalog,
} from '../contracts/inventory-movements-core.contract';
import type {
  QueryStockBalanceDto,
  StockTab,
} from '../dto/query-stock-ledger.dto';
import type { StockBalanceItemDto } from '../dto/stock-ledger-response.dto';
import { toNumber } from '../helpers/decimal.helper';

const QTY = 'COALESCE(s.qty_on_hand, 0)';
const VALUE = 'COALESCE(s.inventory_value, 0)';

const TAB_CONDITION: Record<StockTab, string | null> = {
  ALL: null,
  IN_STOCK: `${QTY} > 0`,
  OUT_OF_STOCK: `${QTY} = 0`,
  NEGATIVE: `${QTY} < 0`,
};

/** Cột bảng tồn khi nguồn dòng là danh mục mã hàng (alias i), số dư gộp (s), nhập xuất (m). */
export function catalogBalanceColumns(
  catalog: StockLedgerItemCatalog,
): TableColumnMap {
  return {
    itemCode: { sql: 'i.itemCode', type: 'text' },
    itemName: { sql: 'i.itemName', type: 'text' },
    unit: { sql: 'i.unit', type: 'text' },
    itemType: { sql: 'i.itemType', type: 'text' },
    ...(catalog.groupField
      ? { itemGroup: { sql: `i.${catalog.groupField}`, type: 'text' as const } }
      : {}),
    qtyOnHand: { sql: QTY, type: 'number' },
    inventoryValue: { sql: VALUE, type: 'number' },
    avgCost: { sql: 'COALESCE(s.avg_cost, 0)', type: 'number' },
    qtyReceived: { sql: 'COALESCE(m.qty_received, 0)', type: 'number' },
    qtyIssued: { sql: 'COALESCE(m.qty_issued, 0)', type: 'number' },
    qtyAdjusted: { sql: 'COALESCE(m.qty_adjusted, 0)', type: 'number' },
  };
}

type RawRow = Record<string, string | number | Date | null>;

/**
 * Bảng tồn theo danh mục: chỉ mã đang dùng (chưa xóa mềm, isActive), số dư các chi nhánh gộp
 * theo mã, mã chưa có phiếu tồn 0. Chỉ đọc; lõi không biết tên bảng danh mục.
 */
export class StockCatalogBalanceQuery {
  readonly columns: TableColumnMap;

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: StockLedgerConfig,
    private readonly catalog: StockLedgerItemCatalog,
    private readonly movementSubquery: (byWarehouse?: boolean) => string,
  ) {
    this.columns = catalogBalanceColumns(catalog);
  }

  base(
    search?: string,
    tab?: StockTab,
    filterPayload?: TableFilterPayload,
    excludeColumn?: string,
    warehouseId?: string,
  ): SelectQueryBuilder<any> {
    const qb = this.dataSource
      .getRepository(this.catalog.entity)
      .createQueryBuilder('i')
      .leftJoin(
        warehouseId ? this.warehouseSubquery() : this.balanceSubquery(),
        's',
        's.item_code = i.itemCode',
      )
      .leftJoin(
        this.movementSubquery(Boolean(warehouseId)),
        'm',
        'm.item_code = i.itemCode',
      )
      .where('i.isDeleted = false')
      .andWhere('i.isActive = true');
    if (warehouseId) qb.setParameter('warehouseId', warehouseId);
    if (this.catalog.where) qb.andWhere(this.catalog.where);
    const term = search?.trim();
    if (term) {
      qb.andWhere('(i.itemCode ILIKE :q OR i.itemName ILIKE :q)', {
        q: `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`,
      });
    }
    const cond = TAB_CONDITION[tab ?? 'ALL'];
    if (cond) qb.andWhere(cond);
    if (filterPayload) {
      applyTableFilters(qb, filterPayload, this.columns, 'bf', excludeColumn);
    }
    return qb;
  }

  async list(query: QueryStockBalanceDto) {
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(200, Math.max(1, query.pageSize ?? 20));
    const filterPayload = parseListFilterPayload({
      column_filters: query.column_filters,
      column_operators: query.column_operators,
    });
    const base = (tab?: StockTab) =>
      this.base(query.search, tab, filterPayload, undefined, query.warehouseId);

    const qb = base(query.stockTab).select('i.id', 'id');
    for (const [key, def] of Object.entries(this.columns)) {
      qb.addSelect(def.sql, key);
    }
    qb.addSelect('COALESCE(s.updated_at, i.updatedAt)', 'updatedAt');
    this.applySort(qb, query.sort);
    const rows = await qb
      .offset((page - 1) * pageSize)
      .limit(pageSize)
      .getRawMany<RawRow>();
    const total = await base(query.stockTab).getCount();
    const sums = await base(query.stockTab)
      .select(`COALESCE(SUM(${QTY}), 0)`, 'qtyOnHand')
      .addSelect(`COALESCE(SUM(${VALUE}), 0)`, 'inventoryValue')
      .addSelect('COALESCE(SUM(m.qty_received), 0)', 'qtyReceived')
      .addSelect('COALESCE(SUM(m.qty_issued), 0)', 'qtyIssued')
      .addSelect('COALESCE(SUM(m.qty_adjusted), 0)', 'qtyAdjusted')
      .getRawOne<RawRow>();
    const tabCounts: Record<string, number> = {};
    for (const tab of Object.keys(TAB_CONDITION) as StockTab[]) {
      tabCounts[tab] = await base(tab).getCount();
    }

    const items = rows.map((r) => this.toItem(r));
    const metric = (key: keyof StockBalanceItemDto) => {
      const t = toNumber(sums?.[key] as string | null);
      const pageSubtotal = items.reduce(
        (acc, item) => acc + Number(item[key] ?? 0),
        0,
      );
      return { total: t, pageSubtotal, cumulative: t };
    };
    return {
      items,
      pagination: buildPagination(page, pageSize, total),
      summaries: {
        qtyOnHand: metric('qtyOnHand'),
        inventoryValue: metric('inventoryValue'),
        qtyReceived: metric('qtyReceived'),
        qtyIssued: metric('qtyIssued'),
        qtyAdjusted: metric('qtyAdjusted'),
      },
      extraData: { tabCounts },
    };
  }

  private applySort(qb: SelectQueryBuilder<any>, sort?: string) {
    const orders = (sort ?? '')
      .split(',')
      .map((t) => t.trim())
      .filter((t) => this.columns[t.replace(/^-/, '')])
      .map((t): [string, 'ASC' | 'DESC'] => [
        this.columns[t.replace(/^-/, '')].sql,
        t.startsWith('-') ? 'DESC' : 'ASC',
      ]);
    if (!orders.length) orders.push(['i.itemCode', 'ASC']);
    orders.forEach(([col, dir], i) =>
      i === 0 ? qb.orderBy(col, dir) : qb.addOrderBy(col, dir),
    );
    qb.addOrderBy('i.id', 'ASC');
  }

  private toItem(r: RawRow): StockBalanceItemDto {
    const text = (v: RawRow[string]) =>
      v == null ? null : String(v as string);
    return {
      id: String(r.id),
      branchId: null,
      itemCode: String(r.itemCode),
      itemName: String(r.itemName ?? ''),
      unit: String(r.unit ?? ''),
      itemType: text(r.itemType),
      itemGroup: text(r.itemGroup),
      qtyOnHand: toNumber(r.qtyOnHand as string),
      avgCost: toNumber(r.avgCost as string),
      inventoryValue: toNumber(r.inventoryValue as string),
      qtyReceived: toNumber(r.qtyReceived as string),
      qtyIssued: toNumber(r.qtyIssued as string),
      qtyAdjusted: toNumber(r.qtyAdjusted as string),
      updatedAt: r.updatedAt as Date,
    };
  }

  /** Số lượng ở một kho; giá trị = số lượng × giá vốn bình quân của chi nhánh có kho đó, từng ngăn riêng. */
  private warehouseSubquery(): string {
    const { warehouses, tables, ledgerScope } = this.config;
    if (!warehouses) {
      throw new BadRequestException('Sổ này không theo dõi tồn theo kho');
    }
    const table = (entity: EntityTarget<ObjectLiteral>) =>
      this.dataSource.getMetadata(entity).tableName;
    return `(
      SELECT
        q.item_code,
        SUM(q.qty_on_hand) AS qty_on_hand,
        SUM(ROUND(q.qty_on_hand * COALESCE(b.inventory_value / NULLIF(b.qty_on_hand, 0), 0), 2)) AS inventory_value,
        CASE WHEN SUM(q.qty_on_hand) <> 0
          THEN ROUND(SUM(q.qty_on_hand * COALESCE(b.inventory_value / NULLIF(b.qty_on_hand, 0), 0)) / SUM(q.qty_on_hand), 2)
          ELSE MAX(b.avg_cost) END AS avg_cost,
        MAX(q.updated_at) AS updated_at
      FROM ${table(warehouses.balance)} q
      JOIN ${table(warehouses.catalog)} w ON w.id = q.warehouse_id
      LEFT JOIN ${table(tables.balance)} b
        ON b.ledger_scope = q.ledger_scope AND b.branch_id = w.branch_id
       AND b.item_code = q.item_code AND b.invoice_flag = q.invoice_flag
      WHERE q.ledger_scope = '${ledgerScope}' AND q.warehouse_id = :warehouseId
      GROUP BY q.item_code
    )`;
  }

  /** Số dư gộp theo mã trong phạm vi ledger; đơn giá BQ = giá trị / số lượng khi tồn khác 0. */
  private balanceSubquery(): string {
    const table = this.dataSource.getMetadata(
      this.config.tables.balance,
    ).tableName;
    return `(
      SELECT
        b.item_code,
        SUM(b.qty_on_hand) AS qty_on_hand,
        SUM(b.inventory_value) AS inventory_value,
        CASE WHEN SUM(b.qty_on_hand) <> 0
          THEN ROUND(SUM(b.inventory_value) / SUM(b.qty_on_hand), 2)
          ELSE MAX(b.avg_cost) END AS avg_cost,
        MAX(b.updated_at) AS updated_at
      FROM ${table} b
      WHERE b.ledger_scope = '${this.config.ledgerScope}'
      GROUP BY b.item_code
    )`;
  }
}
