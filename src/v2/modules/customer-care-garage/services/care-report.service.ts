import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { CARE_FEEDBACK_DEADLINE_HOURS } from './care-query.service';

export interface CareMonthlyReport {
  month: string;
  messages: {
    campaign: string;
    byStatus: Record<string, number>;
    total: number;
    estimatedCost: number;
  }[];
  feedbacks: {
    total: number;
    averageRating: number | null;
    low: number;
    open: number;
    overdue: number;
  };
  optOuts: Record<string, number>;
}

/** `[đầu tháng, đầu tháng sau)` theo giờ VN cho `YYYY-MM`. */
export function vnMonthRange(month: string): { from: Date; to: Date } {
  const [y, m] = month.split('-').map(Number);
  const from = new Date(`${month}-01T00:00:00+07:00`);
  const next =
    m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return { from, to: new Date(`${next}-01T00:00:00+07:00`) };
}

/** Báo cáo tháng (AC 16): số tin theo trạng thái, chi phí ước tính, đánh giá, cờ không nhận tin. Bỏ tin gửi thử. */
@Injectable()
export class CareReportService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async monthly(month: string): Promise<CareMonthlyReport> {
    const { from, to } = vnMonthRange(month);
    const messageRows: {
      campaign: string;
      status: string;
      count: string;
      cost: string | null;
    }[] = await this.dataSource.query(
      `SELECT campaign, status, COUNT(*) AS count, SUM(price_estimate) AS cost
       FROM customer_care_messages_garage
       WHERE campaign <> 'TEST' AND created_at >= $1 AND created_at < $2
       GROUP BY campaign, status`,
      [from, to],
    );
    const byCampaign = new Map<string, CareMonthlyReport['messages'][number]>();
    for (const row of messageRows) {
      const entry = byCampaign.get(row.campaign) ?? {
        campaign: row.campaign,
        byStatus: {},
        total: 0,
        estimatedCost: 0,
      };
      entry.byStatus[row.status] = Number(row.count);
      entry.total += Number(row.count);
      entry.estimatedCost += Number(row.cost ?? 0);
      byCampaign.set(row.campaign, entry);
    }

    const [fb]: {
      total: string;
      avg: string | null;
      low: string;
      open: string;
      overdue: string;
    }[] = await this.dataSource.query(
      `SELECT COUNT(*) AS total, AVG(f.rating) AS avg,
         COUNT(*) FILTER (WHERE f.rating <= COALESCE(s.low_rating_threshold, 3)) AS low,
         COUNT(*) FILTER (WHERE f.handling_status <> 'RESOLVED') AS open,
         COUNT(*) FILTER (
           WHERE f.handling_status = 'NEW'
             AND f.received_at < now() - make_interval(hours => ${CARE_FEEDBACK_DEADLINE_HOURS})
         ) AS overdue
       FROM customer_care_feedbacks_garage f
       LEFT JOIN customer_care_settings_garage s ON s.key = 'THANKS_AFTER_SERVICE'
       WHERE f.received_at >= $1 AND f.received_at < $2`,
      [from, to],
    );
    const optOutRows: { source: string; count: string }[] =
      await this.dataSource.query(
        `SELECT source, COUNT(*) AS count FROM customer_care_opt_outs_garage
         WHERE created_at >= $1 AND created_at < $2 GROUP BY source`,
        [from, to],
      );
    return {
      month,
      messages: [...byCampaign.values()],
      feedbacks: {
        total: Number(fb?.total ?? 0),
        averageRating:
          fb?.avg === null || fb?.avg === undefined
            ? null
            : Math.round(Number(fb.avg) * 100) / 100,
        low: Number(fb?.low ?? 0),
        open: Number(fb?.open ?? 0),
        overdue: Number(fb?.overdue ?? 0),
      },
      optOuts: Object.fromEntries(
        optOutRows.map((r) => [r.source, Number(r.count)]),
      ),
    };
  }
}
