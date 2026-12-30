import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CaseSource, CaseStatus } from '../entities/case-garage.enums';
import { CASE_PERIOD_AT_SQL } from '../helpers/case-list-order';
import type { CaseDashboardDateRange } from './case-dashboard-kpi-query.service';
import { CaseListQueryService } from './case-list-query.service';
import { PENDING_RECEPTION_SQL } from './case-workshop-receptions.query';

export interface CaseTabCounts {
  /** Phiếu tiếp nhận còn chờ lập phiếu dịch vụ. */
  receptions: number;
  /** Phiếu dịch vụ có Kỳ trong khoảng ngày, mọi trạng thái, không gồm OJ. */
  cases: number;
  /** Thẻ chưa xong trên bảng xưởng: xe đã đưa vào bảng và phiếu tiếp nhận còn chờ. */
  workshop: number;
}

/** Số trên các tab trang Hoạt động garage: đếm đúng dữ liệu của từng tab, không dùng số Dashboard. */
@Injectable()
export class CaseTabCountsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly cases: CaseListQueryService,
  ) {}

  /** Không lọc chi nhánh: cả ba tab mở ra đều đang hiện mọi chi nhánh. */
  async count(period: CaseDashboardDateRange): Promise<CaseTabCounts> {
    const [receptions, cases, tracked] = await Promise.all([
      this.pendingReceptions(),
      this.cases
        .baseQuery({ caseSource: CaseSource.REGULAR })
        .andWhere(`${CASE_PERIOD_AT_SQL} BETWEEN :periodStart AND :periodEnd`, {
          periodStart: period.start,
          periodEnd: period.end,
        })
        .getCount(),
      this.cases
        .baseQuery({})
        .andWhere('"c"."workshop_tracked_at" IS NOT NULL')
        .andWhere('"c"."status" NOT IN (:...finished)', {
          finished: [CaseStatus.COMPLETED, CaseStatus.CANCELLED],
        })
        .getCount(),
    ]);
    return { receptions, cases, workshop: tracked + receptions };
  }

  private async pendingReceptions(): Promise<number> {
    const [row] = await this.dataSource.query<{ count: number }[]>(
      `SELECT count(*)::int AS count FROM vehicle_receptions_garage WHERE ${PENDING_RECEPTION_SQL}`,
    );
    return row?.count ?? 0;
  }
}
