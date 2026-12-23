import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import {
  VN_TIME_ZONE,
  vnDayStart,
} from '@/v2/core/platform/base/helpers/vn-time.util';
import { CaseStatus } from '../entities/case-garage.enums';
import type {
  PeriodCasePnlRow,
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
import { PeriodOpexSummaryService } from './period-opex-summary.service';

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
    private readonly opex: PeriodOpexSummaryService,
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

  /** Danh sách phiếu hoàn thành trong kỳ kèm breakdown Doanh thu / Chi phí cho sheet Theo dõi lãi lỗ. */
  async loadCasePnlRows(
    from?: string,
    to?: string,
    branchId?: string,
  ): Promise<PeriodCasePnlRow[]> {
    const params: unknown[] = [];
    const conditions = [
      BASE_FILTER,
      `c.status <> '${CaseStatus.CANCELLED}'`,
      'c.completed_at IS NOT NULL',
    ];
    if (from) {
      params.push(vnDayStart(from.slice(0, 10)));
      conditions.push(`c.completed_at >= $${params.length}`);
    }
    if (to) {
      const nextDay = new Date(`${to.slice(0, 10)}T00:00:00Z`);
      nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      params.push(vnDayStart(nextDay.toISOString().slice(0, 10)));
      conditions.push(`c.completed_at < $${params.length}`);
    }
    if (branchId) {
      params.push(branchId);
      conditions.push(`c.branch_id = $${params.length}`);
    }
    return this.queryCasePnlRows(conditions, params);
  }

  /**
   * Cột "Chi tiết trong kỳ" cho đúng các phiếu đã chọn (file đối chiếu): không lọc ngày hoàn thành hay
   * trạng thái, phiếu chưa xong thì để trống ngày hoàn thành. Trả theo thứ tự `caseIds`.
   */
  async loadCasePnlRowsByIds(caseIds: string[]): Promise<PeriodCasePnlRow[]> {
    if (!caseIds.length) return [];
    // Không áp `BASE_FILTER`: phiếu loại khỏi báo cáo vẫn cần dòng của nó trong file đối chiếu.
    const rows = await this.queryCasePnlRows(
      [
        'c.is_deleted = false',
        'c.external_deleted_at IS NULL',
        'c.id = ANY($1::uuid[])',
      ],
      [caseIds],
    );
    const byId = new Map(rows.map((r) => [r.caseId, r]));
    return caseIds.flatMap((id) => byId.get(id) ?? []);
  }

  private async queryCasePnlRows(
    conditions: string[],
    params: unknown[],
  ): Promise<PeriodCasePnlRow[]> {
    const sql = `
      SELECT c.id::text AS case_id,
             c.case_code,
             COALESCE(TRIM(c.license_plate), '') AS license_plate,
             COALESCE(TRIM(c.chassis_number), '') AS chassis_number,
             COALESCE(TRIM(c.vehicle_brand_name), '') AS vehicle_brand_name,
             COALESCE(TRIM(c.vehicle_model_name), '') AS vehicle_model_name,
             COALESCE(c.voucher_customer_name, c.customer_name, '') AS customer_name,
             COALESCE(c.classification, '') AS classification,
             TO_CHAR(c.completed_at AT TIME ZONE '${VN_TIME_ZONE}', 'YYYY-MM-DD') AS completed_date,
             COALESCE(c.revenue, 0) AS revenue,
             COALESCE(c.cost, 0) AS cost,
             COALESCE(c.vat_amount, 0) AS vat_amount,
             COALESCE(c.kgara_commission_amount, 0) AS commission_amount,
             COALESCE(l.service_revenue, 0) AS service_revenue,
             COALESCE(l.parts_revenue, 0) AS parts_revenue,
             COALESCE(l.parts_cost, 0) AS parts_cost,
             COALESCE(b.name, '') AS branch_name
        FROM cases_garage c
        LEFT JOIN (
          SELECT case_id,
                 SUM(COALESCE(amount_before_tax, 0)) FILTER (WHERE product_type_code = 'DV') AS service_revenue,
                 SUM(COALESCE(amount_before_tax, 0)) FILTER (WHERE product_type_code <> 'DV' OR product_type_code IS NULL) AS parts_revenue,
                 SUM(COALESCE(NULLIF(total_cost, 0), parts_cost, 0)) FILTER (WHERE NOT is_outsourced) AS parts_cost
            FROM case_lines_garage
           WHERE external_deleted_at IS NULL
           GROUP BY case_id
        ) l ON l.case_id = c.id
        LEFT JOIN branches_management b ON b.id = c.branch_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY c.completed_at DESC, c.case_code DESC`;

    const raw: Raw[] = await this.dataSource.query(sql, params);
    const CLASS_LABELS: Record<string, string> = {
      KY_GUI_NOI_BO: 'Ký gửi nội bộ',
      SUA_CHUA_CHUNG: 'Sửa chữa chung',
      OJ: 'Xe ngoài (OJ)',
      OJ_NGOAI: 'Xe ngoài (OJ)',
      KHAC: 'Khác',
    };

    return raw.map((r) => {
      const revenue = num(r.revenue);
      const cost = num(r.cost);
      const vatAmount = num(r.vat_amount);
      const rawDv = num(r.service_revenue);
      const rawPt = num(r.parts_revenue);
      const rawLineRev = rawDv + rawPt;

      // Chuẩn hóa Doanh thu Công DV + Doanh thu Phụ tùng = Tổng Doanh thu phiếu (khớp 100%).
      let serviceRevenue = 0;
      let partsRevenue = 0;
      if (rawLineRev > 0) {
        partsRevenue = Math.round((revenue * rawPt) / rawLineRev);
        serviceRevenue = revenue - partsRevenue;
      } else {
        serviceRevenue = revenue;
      }

      const rawPartsCost = num(r.parts_cost);
      const commissionAmount = num(r.commission_amount);
      const partsCost = Math.min(
        rawPartsCost,
        Math.max(0, cost - commissionAmount),
      );
      const otherCost = cost - partsCost - commissionAmount;
      const grossProfit = revenue - cost;
      const marginRate = revenue > 0 ? grossProfit / revenue : 0;
      const cls = typeof r.classification === 'string' ? r.classification : '';
      const str = (v: unknown) =>
        typeof v === 'string' || typeof v === 'number' ? String(v) : '';

      return {
        caseId: str(r.case_id) || undefined,
        caseCode: str(r.case_code),
        licensePlate: str(r.license_plate),
        chassisNumber: str(r.chassis_number),
        vehicleBrandName: str(r.vehicle_brand_name),
        vehicleModelName: str(r.vehicle_model_name),
        customerName: str(r.customer_name),
        classification: CLASS_LABELS[cls] || cls || 'Khác',
        completedDate: str(r.completed_date) || null,
        serviceRevenue,
        partsRevenue,
        vatAmount,
        revenue,
        partsCost,
        otherCost,
        commissionAmount,
        cost,
        grossProfit,
        marginRate,
        branchName: str(r.branch_name),
      };
    });
  }
}
