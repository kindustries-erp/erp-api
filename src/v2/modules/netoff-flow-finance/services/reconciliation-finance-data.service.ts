import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

import {
  reconLinkKey,
  type ReconCurrent,
} from '@/v2/core/engines/reconciliation';

import { toReconFields } from '../helpers/reconciliation-finance-snapshot.helper';
import {
  GARAGE_PAIRS_SQL,
  type GaragePairRow,
} from '../helpers/reconciliation-finance-web.sql';
import {
  ACTIVE_PAIRS_SQL,
  BRANCH_OPTIONS_SQL,
  EXPORT_INVOICES_SQL,
  EXPORT_SOURCES_SQL,
  INVOICES_BY_CODE_SQL,
  PARTNER_OPTIONS_SQL,
  SOURCES_BY_ID_SQL,
} from '../helpers/reconciliation-finance.sql';
import type {
  ReconInvoiceRow,
  ReconOptionRow,
  ReconPairRow,
  ReconSourceRow,
} from '../helpers/reconciliation-finance.types';

export interface ReconExportScope {
  sourceType: 'BANK' | 'CASH';
  accountId: string | null;
  dateFrom: string;
  dateTo: string;
  branchId: string | null;
}

/** Đọc số liệu cho file đối chiếu. */
@Injectable()
export class ReconciliationFinanceDataService {
  constructor(private readonly dataSource: DataSource) {}

  exportSources(scope: ReconExportScope): Promise<ReconSourceRow[]> {
    return this.dataSource.query(EXPORT_SOURCES_SQL, [
      scope.sourceType,
      scope.accountId,
      scope.dateFrom,
      scope.dateTo,
      scope.branchId,
    ]);
  }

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

  /** Số liệu hiện tại của các dòng tiền, dạng engine so ba chiều dùng. */
  async current(
    sourceIds: string[],
    manager: EntityManager = this.dataSource.manager,
  ): Promise<{ current: ReconCurrent; pairs: Map<string, ReconPairRow> }> {
    const sources = (await manager.query(SOURCES_BY_ID_SQL, [
      sourceIds,
    ])) as ReconSourceRow[];
    const pairs = new Map(
      (await this.pairs(sourceIds, manager)).map((p) => [
        reconLinkKey(p.source_id, p.target_id),
        p,
      ]),
    );
    return {
      pairs,
      current: {
        links: new Map([...pairs].map(([key, p]) => [key, p.amount])),
        fields: new Map(sources.map((s) => [s.id, toReconFields(s)])),
      },
    };
  }

  invoices(
    linkedIds: string[],
    dateFrom: string,
    dateTo: string,
  ): Promise<ReconInvoiceRow[]> {
    return this.dataSource.query(EXPORT_INVOICES_SQL, [
      linkedIds,
      dateFrom,
      dateTo,
    ]);
  }

  /** `${chiều}|${ký hiệu-số}` → id; bỏ mã khớp nhiều hóa đơn. */
  async invoicesByCode(codes: string[]): Promise<Map<string, string>> {
    if (!codes.length) return new Map();
    const rows = (await this.dataSource.query(INVOICES_BY_CODE_SQL, [
      codes,
    ])) as Pick<ReconInvoiceRow, 'id' | 'cash_direction' | 'code'>[];
    const found = new Map<string, string[]>();
    rows.forEach((r) => {
      const key = `${r.cash_direction}|${r.code}`;
      found.set(key, [...(found.get(key) ?? []), r.id]);
    });
    return new Map(
      [...found]
        .filter(([, ids]) => ids.length === 1)
        .map(([key, ids]) => [key, ids[0]]),
    );
  }

  partners(): Promise<ReconOptionRow[]> {
    return this.dataSource.query(PARTNER_OPTIONS_SQL);
  }

  branches(): Promise<ReconOptionRow[]> {
    return this.dataSource.query(BRANCH_OPTIONS_SQL);
  }
}
