import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BranchReference, BranchReferencePort } from '@/v2/core/branches-core';

/**
 * Bảng đang giữ khóa ngoại/cột `branch_id` trỏ tới `branches_management`. Thêm bảng mới ở đây.
 * `match`: điều kiện khớp chi nhánh khi bảng không dùng cột đơn `branch_id` (ví dụ mảng `branch_ids`).
 */
const REFERENCING_TABLES: ReadonlyArray<{
  table: string;
  live?: string;
  match?: string;
}> = [
  { table: 'erp_bank_accounts' },
  { table: 'erp_bank_transactions' },
  { table: 'erp_cash_books' },
  { table: 'erp_journal_entries' },
  { table: 'erp_operating_expenses' },
  // Nhân viên làm được nhiều chi nhánh: cột mảng `branch_ids`
  {
    table: 'employees_management',
    live: 'is_deleted = false',
    match: '$1 = ANY(branch_ids)',
  },
  { table: 'debts_garage', live: 'is_deleted = false' },
  { table: 'debt_allocations_garage' },
  // Phiếu thu chi lõi cashflow-vouchers-core: chi nhánh chính `branch_id` + mảng `branch_ids`
  {
    table: 'cashflow_vouchers_garage',
    live: 'is_deleted = false',
    match: '(branch_id = $1 OR $1 = ANY(branch_ids))',
  },
  {
    table: 'cashflow_vouchers_management',
    live: 'is_deleted = false',
    match: '(branch_id = $1 OR $1 = ANY(branch_ids))',
  },
];

@Injectable()
export class BranchReferenceService extends BranchReferencePort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  async findReferences(branchId: string): Promise<BranchReference[]> {
    const found: BranchReference[] = [];
    for (const { table, live, match } of REFERENCING_TABLES) {
      // Tên bảng và điều kiện lấy từ danh sách cố định ở trên, id đi qua tham số.
      const where = match ?? 'branch_id = $1';
      const rows: Array<{ count: string }> = await this.dataSource.query(
        `SELECT count(*)::text AS count FROM ${table} WHERE ${where}${live ? ` AND ${live}` : ''}`,
        [branchId],
      );
      const count = Number(rows[0]?.count ?? 0);
      if (count > 0) found.push({ table, count });
    }
    return found;
  }
}
