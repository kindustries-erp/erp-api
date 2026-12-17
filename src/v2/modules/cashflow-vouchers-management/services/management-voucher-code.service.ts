import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import type { CashflowManagementSourceType } from '../entities/cashflow-voucher-management.entity';

const PREFIX: Record<CashflowManagementSourceType, string> = {
  BANK: 'BNK',
  CASH: 'CSH',
};

/** Tiền tố mã dòng tiền: `BNK-yyyymmdd` / `CSH-yyyymmdd` (ngày theo giờ VN, YYYY-MM-DD). */
export function managementCodePrefix(
  sourceType: CashflowManagementSourceType,
  transDate: string,
): string {
  return `${PREFIX[sourceType]}-${transDate.slice(0, 10).replace(/-/g, '')}`;
}

/**
 * Sinh mã `BNK|CSH-yyyymmdd-NNNN` (cùng quy tắc với backfill): số tiếp theo trong ngày theo nguồn,
 * bỏ qua mã đã có hoặc đã cấp trong cùng lô (`reserved`). Unique index chặn trùng khi ghi đồng thời.
 */
@Injectable()
export class ManagementVoucherCodeService {
  async next(
    manager: EntityManager,
    sourceType: CashflowManagementSourceType,
    transDate: string,
    reserved: Set<string> = new Set(),
  ): Promise<string> {
    const prefix = managementCodePrefix(sourceType, transDate);
    const [{ count }] = (await manager.query(
      `SELECT count(*)::int AS count FROM cashflow_vouchers_management WHERE voucher_code LIKE $1`,
      [`${prefix}-%`],
    )) as { count: number }[];
    for (let seq = Number(count) + 1; ; seq += 1) {
      const code = `${prefix}-${String(seq).padStart(4, '0')}`;
      if (reserved.has(code)) continue;
      const taken = (await manager.query(
        `SELECT 1 FROM cashflow_vouchers_management WHERE voucher_code = $1 LIMIT 1`,
        [code],
      )) as unknown[];
      if (!taken.length) {
        reserved.add(code);
        return code;
      }
    }
  }
}
