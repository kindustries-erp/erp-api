import { BadRequestException, Injectable } from '@nestjs/common';

import type { PeriodCasePnlRow } from '@/v2/modules/cases-garage/dto/period-report.types';
import { CasePnlDetailService } from '@/v2/modules/cases-garage/services/case-pnl-detail.service';
import { vnToday } from '@/v2/modules/cases-garage/services/period-debt-query.helper';

import { RECONCILIATION_GARAGE_MAX_SOURCE_ROWS } from '../helpers/reconciliation-garage-columns';
import { buildReconciliationGarageSnapshot } from '../helpers/reconciliation-garage-snapshot.helper';
import {
  buildWorkCases,
  buildWorkSnapshot,
} from '../helpers/reconciliation-garage-work-cases.helper';
import { buildWorkRows } from '../helpers/reconciliation-garage-work-rows.helper';
import type { WorkWorkbookData } from '../helpers/reconciliation-garage-work-lines.helper';
import type { ReconciliationGarageCaseInfo } from '../helpers/reconciliation-garage.types';
import {
  ReconciliationGarageDataService,
  type ReconciliationGarageScope,
} from './reconciliation-garage-data.service';
import {
  ReconciliationGarageSourcesService,
  type WorkPeriod,
} from './reconciliation-garage-sources.service';

/** Đọc số liệu của phạm vi đối soát và chụp ảnh để so khi ghi. Không ghi DB. */
@Injectable()
export class ReconciliationGarageCollectService {
  constructor(
    private readonly data: ReconciliationGarageDataService,
    private readonly pnl: CasePnlDetailService,
    private readonly sources: ReconciliationGarageSourcesService,
  ) {}

  async collect(
    scope: ReconciliationGarageScope,
    userId: string | null,
    maxCases: number,
  ) {
    const cases = await this.data.cases(scope, maxCases + 1);
    if (!cases.length) {
      throw new BadRequestException('Không có phiếu dịch vụ nào trong phạm vi');
    }
    if (cases.length > maxCases) this.tooLarge(maxCases, 'phiếu dịch vụ');
    const caseIds = cases.map((c) => c.id);
    const vouchers = await this.data.vouchers(caseIds);
    const pnlRows = await this.pnl.loadForCases(caseIds);
    const pnl = new Map(pnlRows.map((r) => [r.caseId ?? '', r]));
    const work = await this.work(scope, cases, pnl, userId);
    return {
      cases,
      work,
      snapshot: {
        ...buildReconciliationGarageSnapshot(cases, vouchers),
        work: buildWorkSnapshot(
          work.cases,
          work.rows,
          work.sources.debts,
          work.access,
        ),
      },
    };
  }

  /** Dữ liệu sáu sheet đối soát; chứng từ người gọi không được xem thì không đọc. */
  private async work(
    scope: ReconciliationGarageScope,
    cases: ReconciliationGarageCaseInfo[],
    pnl: Map<string, PeriodCasePnlRow>,
    userId: string | null,
  ): Promise<WorkWorkbookData & { documents: WorkPeriod }> {
    const access = await this.sources.access(userId);
    const flags = await this.sources.caseFlags(cases.map((c) => c.id));
    const period = workPeriod(scope, cases);
    const documents = sourcePeriod(period);
    const sources = await this.sources.load(
      cases,
      flags,
      period,
      access,
      documents,
    );
    const workCases = buildWorkCases(cases, pnl, flags);
    const rows = buildWorkRows(workCases, sources);
    if (rows.length > RECONCILIATION_GARAGE_MAX_SOURCE_ROWS) {
      this.tooLarge(RECONCILIATION_GARAGE_MAX_SOURCE_ROWS, 'dòng đối soát');
    }
    return { cases: workCases, rows, sources, access, documents };
  }

  private tooLarge(max: number, unit: string): never {
    throw new BadRequestException(
      `Vượt ${max} ${unit}, hãy thu hẹp khoảng ngày`,
    );
  }
}

/** Kỳ của các sheet nguồn. Đối soát theo phiếu lấy từ đầu tháng của phiếu cũ nhất tới hôm nay. */
export function workPeriod(
  scope: ReconciliationGarageScope,
  cases: { caseDate: string }[],
  today = vnToday(),
): WorkPeriod {
  if (scope.dateFrom && scope.dateTo) {
    return { from: scope.dateFrom, to: scope.dateTo };
  }
  const first = cases.map((c) => c.caseDate).sort()[0];
  return { from: `${first.slice(0, 7)}-01`, to: today };
}

/** Hóa đơn, sao kê để chọn: từ 01/10 năm trước tới hết năm của kỳ, vì chứng từ hay về khác tháng với phiếu. */
export const sourcePeriod = ({ from, to }: WorkPeriod): WorkPeriod => ({
  from: `${Number(from.slice(0, 4)) - 1}-10-01`,
  to: `${to.slice(0, 4)}-12-31`,
});
