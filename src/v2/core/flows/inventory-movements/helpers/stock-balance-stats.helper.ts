import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import type { StockTab } from '../dto/query-stock-ledger.dto';
import type { StockBalanceStatsResponseDto } from '../dto/stock-ledger-response.dto';
import { toNumber } from './decimal.helper';

type StatsRow = Record<StockTab | 'qtyOnHand' | 'inventoryValue', string>;

/**
 * Số mã theo từng tab, tổng tồn và trị giá, gộp trong một câu truy vấn.
 * `qb` là nguồn dòng của bảng tồn (chưa lọc) nên số luôn khớp danh sách.
 */
export async function loadStockBalanceStats(
  qb: SelectQueryBuilder<ObjectLiteral>,
  qtySql: string,
  valueSql: string,
): Promise<StockBalanceStatsResponseDto> {
  const row = await qb
    .select('COUNT(*)', 'ALL')
    .addSelect(`COUNT(*) FILTER (WHERE ${qtySql} > 0)`, 'IN_STOCK')
    .addSelect(`COUNT(*) FILTER (WHERE ${qtySql} = 0)`, 'OUT_OF_STOCK')
    .addSelect(`COUNT(*) FILTER (WHERE ${qtySql} < 0)`, 'NEGATIVE')
    .addSelect(`COALESCE(SUM(${qtySql}), 0)`, 'qtyOnHand')
    .addSelect(`COALESCE(SUM(${valueSql}), 0)`, 'inventoryValue')
    .getRawOne<StatsRow>();
  const stockState: Record<StockTab, number> = {
    ALL: toNumber(row?.ALL),
    IN_STOCK: toNumber(row?.IN_STOCK),
    OUT_OF_STOCK: toNumber(row?.OUT_OF_STOCK),
    NEGATIVE: toNumber(row?.NEGATIVE),
  };
  return {
    total: stockState.ALL,
    groups: { stockState },
    metrics: {
      qtyOnHand: toNumber(row?.qtyOnHand),
      inventoryValue: toNumber(row?.inventoryValue),
    },
  };
}
