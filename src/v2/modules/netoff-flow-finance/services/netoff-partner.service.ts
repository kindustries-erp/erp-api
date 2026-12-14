import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { buildPagination } from '@/common/utils/paginated-result';
import { buildUnallocatedByTaxSql } from '@/erp-invoices-core/services/sub-services/invoice-debts-unallocated.helper';
import type { SuggestionVoucher } from '@/v2/core/cashflow-links-flow-core';
import { allocateOldestFirst } from '@/v2/core/netoff-flow-core';

import type {
  NetoffOpenInvoiceDto,
  NetoffPartnerDto,
} from '../dto/netoff-response.dto';
import {
  toNetoffHistoryDto,
  toNetoffOpenInvoice,
  type NetoffHistoryRow,
  type NetoffOpenInvoiceRow,
} from '../helpers/netoff-partner.mapper';
import {
  buildOtherPartnerNettedSql,
  buildPartnerOpenInvoicesSql,
  buildPartnerUnallocatedSql,
  PARTNER_SQL,
  SOURCE_HISTORY_SQL,
} from '../helpers/netoff-partner.sql';
import { NetoffFlowCommandService } from './netoff-flow-command.service';
import { NetoffFlowQueryService } from './netoff-flow-query.service';

interface PartnerRow {
  id: string;
  name: string;
  tax_code: string | null;
}

/** Đọc công nợ của đối tượng trên một dòng tiền và lịch sử cấn trừ của dòng đó. Chỉ đọc. */
@Injectable()
export class NetoffPartnerService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly flow: NetoffFlowCommandService,
    private readonly query: NetoffFlowQueryService,
  ) {}

  /** Hóa đơn còn phải cấn của đối tượng, kèm đề xuất rải số còn lại từ hóa đơn cũ nhất. */
  async overview(voucher: SuggestionVoucher) {
    await this.flow.refresh([voucher.id]);
    const source = await this.query.source(voucher.id);
    const [partner] = voucher.partnerId
      ? ((await this.dataSource.query(PARTNER_SQL, [
          voucher.partnerId,
        ])) as PartnerRow[])
      : [];
    if (!partner) return this.response([], 0, 0, null, null, []);

    // Tiền thu trả cho hóa đơn bán, tiền chi trả cho hóa đơn mua.
    const direction = voucher.direction === 'IN' ? 'OUT' : 'IN';
    const byTaxCode = !!partner.tax_code;
    const params = [partner.tax_code ?? partner.name, voucher.id];
    const rows = (await this.dataSource.query(
      buildPartnerOpenInvoicesSql(direction, byTaxCode),
      params,
    )) as NetoffOpenInvoiceRow[];
    const others = (await this.dataSource.query(
      buildOtherPartnerNettedSql(direction, byTaxCode),
      params,
    )) as { other_code: string }[];
    const proposals = source.blockedReason
      ? []
      : allocateOldestFirst(
          source.remaining,
          rows
            .filter((r) => !r.netted_with_source)
            .map((r) => ({
              id: r.id,
              date: r.issue_date,
              remaining: Number(r.remaining),
            })),
        );
    const proposed = new Map(proposals.map((p) => [p.targetId, p.amount]));
    return this.response(
      rows.map((row) => toNetoffOpenInvoice(row, proposed.get(row.id) ?? 0)),
      Number(rows[0]?.open_total ?? 0),
      Number(rows[0]?.open_count ?? 0),
      { id: partner.id, name: partner.name, taxCode: partner.tax_code },
      partner.tax_code
        ? await this.unallocated(direction, partner.tax_code)
        : null,
      others.map((row) => row.other_code),
    );
  }

  async history(sourceId: string) {
    const rows = (await this.dataSource.query(SOURCE_HISTORY_SQL, [
      sourceId,
    ])) as NetoffHistoryRow[];
    const items = rows.map(toNetoffHistoryDto);
    return {
      items,
      pagination: buildPagination(1, Math.max(items.length, 1), items.length),
      extraData: { sourceId },
    };
  }

  private async unallocated(
    direction: 'IN' | 'OUT',
    taxCode: string,
  ): Promise<number> {
    const [row] = (await this.dataSource.query(
      buildPartnerUnallocatedSql(buildUnallocatedByTaxSql(direction)),
      [taxCode],
    )) as { unallocated: number }[];
    return Number(row?.unallocated ?? 0);
  }

  private response(
    items: NetoffOpenInvoiceDto[],
    openTotal: number,
    openCount: number,
    partner: NetoffPartnerDto | null,
    unallocated: number | null,
    otherPartnerCodes: string[],
  ) {
    return {
      items,
      pagination: buildPagination(1, Math.max(items.length, 1), openCount),
      extraData: {
        partner,
        openTotal,
        openCount,
        unallocated,
        otherPartnerCodes,
      },
    };
  }
}
