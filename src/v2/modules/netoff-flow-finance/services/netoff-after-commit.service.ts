import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';

import type {
  NetoffFlowEvent,
  NetoffFlowEventPort,
} from '@/v2/core/flows/netoff';
import { FlowEventBus } from '@/v2/core/platform/flow-events';

import {
  MARK_FULLY_INVOICED_SQL,
  SOURCE_BRANCHES_SQL,
} from '../helpers/netoff-flow.sql';
import { NetoffInvoiceBranchService } from './netoff-invoice-branch.service';

const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Việc sau khi cấn trừ đã commit, giữ đúng như V1: gán chi nhánh cho hóa đơn chưa có (khi dòng
 * tiền có đúng một chi nhánh), chuyển dòng tiền đã cấn hết hóa đơn sang Có HĐ, và báo dòng tiền
 * đã đổi để hạch toán V2 dựng lại bút toán. Lỗi chỉ ghi log.
 */
@Injectable()
export class NetoffAfterCommitService implements NetoffFlowEventPort {
  private readonly logger = new Logger('NetoffAfterCommit');

  constructor(
    private readonly dataSource: DataSource,
    private readonly invoiceBranch: NetoffInvoiceBranchService,
    private readonly bus: FlowEventBus,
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
    // Trước khi báo đổi, để bút toán dựng lại đã thấy trạng thái Có HĐ.
    await this.markFullyInvoiced(events).catch((error) =>
      this.logger.warn(`Không cập nhật trạng thái hóa đơn: ${message(error)}`),
    );
    await this.bus.publish(
      events.map((e) => ({
        type: 'DOCUMENT_CHANGED',
        scope: 'CASHFLOW',
        ids: [e.documentId],
        actorId: e.actorId ?? null,
      })),
    );
  }

  private async markFullyInvoiced(events: NetoffFlowEvent[]): Promise<void> {
    const ids = [
      ...new Set(
        events
          .filter(
            (e) =>
              e.type === 'NETOFF_ALLOCATED' &&
              e.payload.targetType === 'INVOICE',
          )
          .map((e) => e.documentId),
      ),
    ];
    if (ids.length) await this.dataSource.query(MARK_FULLY_INVOICED_SQL, [ids]);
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
