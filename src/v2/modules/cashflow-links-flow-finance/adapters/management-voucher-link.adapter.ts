import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import type {
  CashflowLinkDirection,
  CashflowLinkVoucherPort,
} from '@/v2/core/cashflow-links-flow-core';

import type { SuggestionVoucher } from '../helpers/cashflow-invoice-link-scorer.helper';
import {
  LOCK_MANAGEMENT_VOUCHERS_SQL,
  READ_MANAGEMENT_VOUCHERS_SQL,
} from '../helpers/finance-invoice-link.sql';

export type ManagementSourceType = 'BANK' | 'CASH';

/** Dòng tiền V2 kèm nguồn (BANK/CASH) để kiểm quyền và diễn giải để gợi ý. */
export interface ManagementLinkVoucher extends SuggestionVoucher {
  sourceType: ManagementSourceType;
}

interface VoucherRow {
  id: string;
  voucher_code: string;
  source_type: ManagementSourceType;
  description: string | null;
  direction: CashflowLinkDirection;
  amount: number | string;
  trans_date: string;
  partner_id: string | null;
  branch_ids: string[] | null;
}

export function toManagementLinkVoucher(
  row: VoucherRow,
): ManagementLinkVoucher {
  return {
    id: row.id,
    voucherCode: row.voucher_code,
    sourceType: row.source_type,
    description: row.description,
    direction: row.direction,
    amount: Number(row.amount) || 0,
    transDate: row.trans_date,
    partnerId: row.partner_id,
    branchIds: row.branch_ids ?? [],
  };
}

/**
 * Cổng dòng tiền của cashflow-links-flow-finance trên `cashflow_vouchers_management`: chỉ đọc
 * hoặc khóa (`FOR UPDATE`), không ghi. Ngoài phạm vi chi nhánh header thì coi như không có.
 */
@Injectable()
export class ManagementVoucherLinkAdapter implements CashflowLinkVoucherPort {
  async lockVouchers(
    manager: EntityManager,
    ids: string[],
    branchId: string | null,
  ): Promise<ManagementLinkVoucher[]> {
    return this.load(manager, LOCK_MANAGEMENT_VOUCHERS_SQL, ids, branchId);
  }

  async readVouchers(
    manager: EntityManager,
    ids: string[],
    branchId: string | null,
  ): Promise<ManagementLinkVoucher[]> {
    return this.load(manager, READ_MANAGEMENT_VOUCHERS_SQL, ids, branchId);
  }

  private async load(
    manager: EntityManager,
    sql: string,
    ids: string[],
    branchId: string | null,
  ): Promise<ManagementLinkVoucher[]> {
    if (!ids.length) return [];
    const rows = (await manager.query(sql, [ids, branchId])) as VoucherRow[];
    return rows.map(toManagementLinkVoucher);
  }
}
