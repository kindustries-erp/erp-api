import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { MASTER_TABLES } from '../helpers/cashflow-master.sql';

/** Tài khoản NH hoặc sổ quỹ đang dùng một tài khoản kế toán. */
export interface CashflowMasterUsage {
  kind: 'BANK' | 'CASH';
  name: string;
  branchName: string | null;
}

const { BANK, CASH } = MASTER_TABLES;

const ACCOUNTING_ACCOUNTS_SQL = `
  SELECT id, accounting_account_id AS "accountId" FROM ${BANK.table} WHERE id = ANY($1::uuid[])
  UNION ALL
  SELECT id, accounting_account_id AS "accountId" FROM ${CASH.table} WHERE id = ANY($1::uuid[])
`;

const usageSql = (
  kind: CashflowMasterUsage['kind'],
  table: string,
  nameColumn: string,
) => `
  SELECT '${kind}' AS kind, a.${nameColumn} AS name, br.name AS "branchName"
    FROM ${table} a
    LEFT JOIN branches_management br ON br.id = a.branch_id
   WHERE a.accounting_account_id = $1::uuid AND a.is_deleted = false
`;

const USAGE_SQL = `${usageSql('BANK', BANK.table, 'account_name')}
  UNION ALL ${usageSql('CASH', CASH.table, 'name')}`;

/**
 * Cửa đọc tài khoản NH và sổ quỹ cho module khác của v2. Dữ liệu còn ở bảng cũ; khi chuyển
 * sang bảng v2 riêng (KINDU-4252) chỉ sửa lớp này. Chỉ phụ thuộc `DataSource` để module
 * danh mục tài khoản dùng được mà không tạo vòng import.
 */
@Injectable()
export class CashflowMasterLookupService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** `id` tài khoản NH / sổ quỹ → `id` tài khoản kế toán đang gắn. */
  async accountingAccountsOf(
    masterIds: string[],
  ): Promise<Map<string, string>> {
    if (!masterIds.length) return new Map();
    const found: { id: string; accountId: string | null }[] =
      await this.dataSource.query(ACCOUNTING_ACCOUNTS_SQL, [masterIds]);
    return new Map(
      found.flatMap((f) => (f.accountId ? [[f.id, f.accountId]] : [])),
    );
  }

  /** Danh mục chưa xóa đang gắn tài khoản kế toán, kèm chi nhánh. */
  listUsingAccount(
    accountId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<CashflowMasterUsage[]> {
    return manager.query(USAGE_SQL, [accountId]);
  }
}
