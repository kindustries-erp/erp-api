import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

import {
  reconLinkKey,
  type ReconCurrent,
  type ReconFields,
} from '@/v2/core/engines/reconciliation';

import {
  GARAGE_PAIRS_SQL,
  type GaragePairRow,
} from '../helpers/reconciliation-finance-web.sql';
import {
  ACTIVE_PAIRS_SQL,
  BRANCH_OPTIONS_SQL,
  INVOICES_BY_ID_SQL,
  PARTNER_OPTIONS_SQL,
  SOURCES_BY_ID_SQL,
} from '../helpers/reconciliation-finance.sql';
import type {
  ReconOptionRow,
  ReconPairRow,
  ReconSourceRow,
} from '../helpers/reconciliation-finance.types';

const toReconFields = (row: ReconSourceRow): ReconFields => ({
  partnerId: row.partner_id,
  classification: row.classification,
  purpose: row.purpose,
  branchIds: row.branch_ids.join(',') || null,
  note: row.note?.trim() || null,
});

/** Đọc cặp đang cấn, giá trị hiện tại và danh mục cho đối soát. */
@Injectable()
export class ReconciliationFinanceDataService {
  constructor(private readonly dataSource: DataSource) {}

  pairs(
    sourceIds: string[],
    manager: EntityManager = this.dataSource.manager,
  ): Promise<ReconPairRow[]> {
    return manager.query(ACTIVE_PAIRS_SQL, [sourceIds]);
  }

  /** Cặp do phiếu dịch vụ garage tạo, khóa theo `reconLinkKey`. Chỉ sửa ở đối soát garage. */
  async garagePairs(
    sourceIds: string[],
    manager: EntityManager = this.dataSource.manager,
  ): Promise<Map<string, GaragePairRow>> {
    if (!sourceIds.length) return new Map();
    const rows = (await manager.query(GARAGE_PAIRS_SQL, [
      sourceIds,
    ])) as GaragePairRow[];
    return new Map(rows.map((r) => [reconLinkKey(r.sourceId, r.invoiceId), r]));
  }

  /** Số liệu hiện tại của các chứng từ (id dòng tiền và id hóa đơn lẫn nhau), dạng engine so ba chiều dùng. */
  async current(
    ids: string[],
    manager: EntityManager = this.dataSource.manager,
  ): Promise<{ current: ReconCurrent; pairs: Map<string, ReconPairRow> }> {
    const sources = (await manager.query(SOURCES_BY_ID_SQL, [
      ids,
    ])) as ReconSourceRow[];
    const invoices = (await manager.query(INVOICES_BY_ID_SQL, [ids])) as {
      id: string;
      purposeId: string | null;
      note: string | null;
    }[];
    const pairs = new Map(
      (await this.pairs(ids, manager)).map((p) => [
        reconLinkKey(p.source_id, p.target_id),
        p,
      ]),
    );
    return {
      pairs,
      current: {
        links: new Map([...pairs].map(([key, p]) => [key, p.amount])),
        fields: new Map<string, ReconFields>([
          ...sources.map((s) => [s.id, toReconFields(s)] as const),
          ...invoices.map(
            (i) =>
              [
                i.id,
                { invoicePurpose: i.purposeId, invoiceNote: i.note },
              ] as const,
          ),
        ]),
      },
    };
  }

  partners(): Promise<ReconOptionRow[]> {
    return this.dataSource.query(PARTNER_OPTIONS_SQL);
  }

  branches(): Promise<ReconOptionRow[]> {
    return this.dataSource.query(BRANCH_OPTIONS_SQL);
  }
}
