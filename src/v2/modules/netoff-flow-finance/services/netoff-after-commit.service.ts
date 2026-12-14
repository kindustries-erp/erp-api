import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { InvoiceBranchService } from '@/erp-invoices-core/services/invoice-branch.service';
import type {
  NetoffFlowEvent,
  NetoffFlowEventPort,
} from '@/v2/core/netoff-flow-core';
import { PostingFlowService } from '@/v2/modules/posting-flow-finance/services/posting-flow.service';

import { SOURCE_BRANCHES_SQL } from '../helpers/netoff-flow.sql';

const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Việc sau khi cấn trừ đã commit, giữ đúng như V1: gán chi nhánh cho hóa đơn chưa có (khi dòng
 * tiền có đúng một chi nhánh) và dựng lại bút toán chờ duyệt (V2) của dòng tiền. Lỗi chỉ ghi log.
 */
@Injectable()
export class NetoffAfterCommitService implements NetoffFlowEventPort {
  private readonly logger = new Logger('NetoffAfterCommit');

  constructor(
    private readonly dataSource: DataSource,
    private readonly invoiceBranch: InvoiceBranchService,
    private readonly postingFlow: PostingFlowService,
  ) {}

  async publish(events: NetoffFlowEvent[]): Promise<void> {
    events.forEach((e) =>
      this.logger.log(
        `${e.type} ${e.documentId} -> ${e.payload.targetType} ${e.payload.targetId} ` +
          `${e.payload.amount} bởi ${e.actorId ?? 'unknown'}`,
      ),
    );
    await this.assignBranches(events).catch((error) =>
      this.logger.warn(`Không gán được chi nhánh: ${message(error)}`),
    );
    await this.postingFlow.refreshQuietly('CASHFLOW', [
      ...new Set(events.map((e) => e.documentId)),
    ]);
  }

  private async assignBranches(events: NetoffFlowEvent[]): Promise<void> {
    const allocated = events.filter(
      (e) =>
        e.type === 'NETOFF_ALLOCATED' && e.payload.targetType === 'INVOICE',
    );
    if (!allocated.length) return;
    const rows = (await this.dataSource.query(SOURCE_BRANCHES_SQL, [
      [...new Set(allocated.map((e) => e.documentId))],
    ])) as { id: string; branch_ids: string[] }[];
    for (const row of rows) {
      if (row.branch_ids.length !== 1) continue;
      await this.invoiceBranch.assign(
        allocated
          .filter((e) => e.documentId === row.id)
          .map((e) => e.payload.targetId),
        row.branch_ids,
        { onlyIfUnassigned: true },
      );
    }
  }
}
