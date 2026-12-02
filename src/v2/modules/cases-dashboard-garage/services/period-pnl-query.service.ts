import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import {
  VN_TIME_ZONE,
  vnDayStart,
} from '@/v2/core/base-core/helpers/vn-time.util';
import { CaseStatus } from '../../cases-garage/entities/case-garage.enums';
import type {
  PeriodMonthRef,
  PeriodPnlCaseTotals,
  PeriodPnlMonthRow,
} from '../dto/period-report.types';
import { BASE_FILTER, CLASS_SQL } from '../helpers/case-dashboard.sql';
import {
  buildPnlMonthRow,
  monthKey,
  monthWindow,
} from '../helpers/period-pnl.helper';
import { LegacyOpexSummary } from '../legacy-source/legacy-opex-summary.port';

/** Số tháng đọc chi phí nhập tay V1 song song, như V1. */
const OPEX_CONCURRENCY = 3;

type Raw = Record<string, unknown>;

const SEGMENTS = {
  kyGui: CLASS_SQL.KY_GUI_NOI_BO,
  suaChuaChung: CLASS_SQL.SUA_CHUA_CHUNG,
  oj: CLASS_SQL.OJ_NGOAI,
} as const;

const segmentSelects = Object.entries(SEGMENTS)
  .map(
    ([key, cond]) => `
      COUNT(*) FILTER (WHERE ${cond})::int AS "${key}_count",
      COALESCE(SUM(c.revenue) FILTER (WHERE ${cond}), 0) AS "${key}_revenue",
      COALESCE(SUM(c.cost) FILTER (WHERE ${cond}), 0) AS "${key}_cogs"`,
  )
  .join(',');

/**
 * Phiếu hoàn thành theo tháng giờ VN: đã loại phiếu xóa, phiếu loại khỏi báo cáo, phiếu hủy.
 * Toàn công ty như lãi lỗ V1 (chi phí nhập tay không có chi nhánh).
 */
const CASE_TOTALS_SQL = `
  SELECT TO_CHAR(c.completed_at AT TIME ZONE '${VN_TIME_ZONE}', 'YYYY-MM') AS ym,
         COUNT(*)::int AS case_count,
         COALESCE(SUM(c.revenue), 0) AS revenue,
         COALESCE(SUM(c.cost), 0) AS cogs,${segmentSelects}
    FROM cases_garage c
   WHERE ${BASE_FILTER}
     AND c.status <> '${CaseStatus.CANCELLED}'
     AND c.completed_at >= $1 AND c.completed_at < $2
   GROUP BY 1`;

const num = (v: unknown) => Number(v) || 0;

function toCaseTotals(r: Raw | undefined): PeriodPnlCaseTotals {
  const seg = (key: string) => ({
    caseCount: num(r?.[`${key}_count`]),
    revenue: num(r?.[`${key}_revenue`]),
    cogs: num(r?.[`${key}_cogs`]),
  });
  return {
    caseCount: num(r?.case_count),
    revenue: num(r?.revenue),
    cogs: num(r?.cogs),
    kyGui: seg('kyGui'),
    suaChuaChung: seg('suaChuaChung'),
    oj: seg('oj'),
  };
}

const firstDay = (ref: PeriodMonthRef) => `${monthKey(ref)}-01`;

/** Lãi lỗ theo tháng cho báo cáo kỳ V2: phần phiếu theo quy tắc V2, chi phí nhập tay đọc từ V1. */
@Injectable()
export class PeriodPnlQueryService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly opex: LegacyOpexSummary,
  ) {}

  /** `count` tháng liên tiếp kết thúc ở `end`, cũ đến mới. */
  async loadMonthly(
    end: PeriodMonthRef,
    count = 12,
  ): Promise<PeriodPnlMonthRow[]> {
    const months = monthWindow(end, count);
    const next =
      end.month === 12
        ? { year: end.year + 1, month: 1 }
        : { year: end.year, month: end.month + 1 };
    const raw: Raw[] = await this.dataSource.query(CASE_TOTALS_SQL, [
      vnDayStart(firstDay(months[0])),
      vnDayStart(firstDay(next)),
    ]);
    const byMonth = new Map(raw.map((r) => [String(r.ym), r]));

    const rows: PeriodPnlMonthRow[] = [];
    for (let i = 0; i < months.length; i += OPEX_CONCURRENCY) {
      const chunk = months.slice(i, i + OPEX_CONCURRENCY);
      const opex = await Promise.all(chunk.map((m) => this.opex.forMonth(m)));
      chunk.forEach((m, idx) =>
        rows.push(
          buildPnlMonthRow(
            m,
            toCaseTotals(byMonth.get(monthKey(m))),
            opex[idx],
          ),
        ),
      );
    }
    return rows;
  }
}
