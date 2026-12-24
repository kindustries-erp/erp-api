import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, DeepPartial, EntityTarget } from 'typeorm';

import {
  buildPagination,
  type PaginationMeta,
} from '@/common/utils/paginated-result';

import type { CashflowManagementSourceType } from '../entities/cashflow-voucher-management.entity';
import {
  type CreateBankAccountBalanceDto,
  type CreateBankStatementFileDto,
  type CreateCashBookBalanceDto,
  FinanceBankAccountBalance,
  FinanceStatementFile,
  FinanceCashBookBalance,
  type UpdateBankAccountBalanceDto,
  type UpdateCashBookBalanceDto,
} from '../entities/finance-masters';

type Balance = FinanceBankAccountBalance | FinanceCashBookBalance;

const BALANCE: Record<
  CashflowManagementSourceType,
  {
    target: EntityTarget<Balance>;
    fk: 'bankAccountId' | 'cashBookId';
    ownerTable: string;
  }
> = {
  BANK: {
    target: FinanceBankAccountBalance,
    fk: 'bankAccountId',
    ownerTable: 'finance_bank_accounts',
  },
  CASH: {
    target: FinanceCashBookBalance,
    fk: 'cashBookId',
    ownerTable: 'finance_cash_books',
  },
};

export interface StatementFileQuery {
  page?: number;
  pageSize?: number;
  branchId?: string;
  bankAccountId?: string;
  cashBookId?: string;
}

export interface StatementFileRow {
  id: string;
  branchId: string | null;
  bankAccountId: string | null;
  cashBookId: string | null;
  accountLabel: string | null;
  periodDate: string | null;
  fileId: string;
  fileName: string;
  note: string | null;
  createdAt: Date;
}

const STATEMENT_FILES_SQL = `
  SELECT f.id, f.branch_id AS "branchId", f.bank_account_id AS "bankAccountId",
         f.cash_book_id AS "cashBookId",
         COALESCE(a.account_name, c.name) AS "accountLabel",
         f.period_date AS "periodDate", f.file_id AS "fileId",
         COALESCE(s.filename_download, s.filename_disk, 'Unknown file') AS "fileName",
         f.note, f.created_at AS "createdAt", count(*) OVER()::int AS "__total"
    FROM finance_statement_files f
    LEFT JOIN finance_bank_accounts a ON a.id = f.bank_account_id
    LEFT JOIN finance_cash_books c ON c.id = f.cash_book_id
    LEFT JOIN sys_files s ON s.id = f.file_id
   WHERE f.is_deleted = false
     AND ($1::uuid IS NULL OR f.branch_id = $1::uuid)
     AND ($2::uuid IS NULL OR f.bank_account_id = $2::uuid)
     AND ($3::uuid IS NULL OR f.cash_book_id = $3::uuid)
   ORDER BY f.period_date ASC NULLS LAST, f.created_at DESC
   LIMIT $4 OFFSET $5
`;

const plainBalance = (b: Balance) => {
  const {
    bankAccount: _a,
    isDeleted: _d,
    ...rest
  } = b as FinanceBankAccountBalance;
  const { cashBook: _c, ...out } = rest as typeof rest & { cashBook?: unknown };
  return out;
};

/** Số dư đầu kỳ (tài khoản NH / sổ quỹ) và file sao kê đính kèm của dòng tiền v2. Xóa đều là xóa mềm. */
@Injectable()
export class CashflowMasterBalanceService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Tài khoản NH / sổ quỹ phải thuộc chi nhánh đang khóa; không khóa thì bỏ qua. */
  async assertOwnerInBranch(
    kind: CashflowManagementSourceType,
    ownerId: string | undefined | null,
    scopeBranchId?: string,
  ): Promise<void> {
    if (!scopeBranchId) return;
    const rows: { branchId: string | null }[] = ownerId
      ? await this.dataSource.query(
          `SELECT branch_id AS "branchId" FROM ${BALANCE[kind].ownerTable} WHERE id = $1`,
          [ownerId],
        )
      : [];
    if (rows[0]?.branchId !== scopeBranchId) {
      throw new ForbiddenException(
        'Tài khoản hoặc sổ quỹ không thuộc chi nhánh được phép.',
      );
    }
  }

  /** Số dư đầu kỳ phải thuộc tài khoản / sổ quỹ của chi nhánh đang khóa. */
  async assertBalanceInBranch(
    kind: CashflowManagementSourceType,
    id: string,
    scopeBranchId?: string,
  ): Promise<void> {
    if (!scopeBranchId) return;
    const { target, fk } = BALANCE[kind];
    const row = await this.dataSource
      .getRepository(target)
      .findOne({ where: { id, isDeleted: false } });
    await this.assertOwnerInBranch(
      kind,
      (row as Record<string, string | undefined> | null)?.[fk],
      scopeBranchId,
    );
  }

  async listBalances(kind: CashflowManagementSourceType, ownerId: string) {
    const { target, fk } = BALANCE[kind];
    const rows = await this.dataSource.getRepository(target).find({
      where: { [fk]: ownerId, isDeleted: false } as never,
      order: { periodDate: 'DESC' },
    });
    return rows.map(plainBalance);
  }

  async createBalance(
    kind: CashflowManagementSourceType,
    dto: CreateBankAccountBalanceDto | CreateCashBookBalanceDto,
  ) {
    const repo = this.dataSource.getRepository(BALANCE[kind].target);
    return plainBalance(
      await repo.save(repo.create(dto as DeepPartial<Balance>)),
    );
  }

  async updateBalance(
    kind: CashflowManagementSourceType,
    id: string,
    dto: UpdateBankAccountBalanceDto | UpdateCashBookBalanceDto,
  ) {
    const repo = this.dataSource.getRepository(BALANCE[kind].target);
    const row = await repo.findOne({ where: { id, isDeleted: false } });
    if (!row) throw new NotFoundException('Không có số dư đầu kỳ');
    Object.assign(row, dto);
    return plainBalance(await repo.save(row));
  }

  async removeBalance(kind: CashflowManagementSourceType, id: string) {
    const repo = this.dataSource.getRepository(BALANCE[kind].target);
    const row = await repo.findOne({ where: { id, isDeleted: false } });
    if (!row) throw new NotFoundException('Không có số dư đầu kỳ');
    row.isDeleted = true;
    await repo.save(row);
    return { success: true, id };
  }

  async listStatementFiles(
    q: StatementFileQuery,
  ): Promise<{ items: StatementFileRow[]; pagination: PaginationMeta }> {
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(200, Math.max(1, Number(q.pageSize) || 20));
    const rows = (await this.dataSource.query(STATEMENT_FILES_SQL, [
      q.branchId ?? null,
      q.bankAccountId ?? null,
      q.cashBookId ?? null,
      pageSize,
      (page - 1) * pageSize,
    ])) as (StatementFileRow & { __total: number })[];
    const total = rows[0]?.__total ?? 0;
    return {
      items: rows.map(({ __total: _t, ...r }) => r),
      pagination: buildPagination(page, pageSize, total),
    };
  }

  async createStatementFile(dto: CreateBankStatementFileDto) {
    if (!dto.bankAccountId === !dto.cashBookId) {
      throw new BadRequestException(
        'Chọn đúng một trong bankAccountId hoặc cashBookId',
      );
    }
    const repo = this.dataSource.getRepository(FinanceStatementFile);
    const {
      bankAccount: _a,
      cashBook: _c,
      isDeleted: _d,
      ...out
    } = await repo.save(repo.create(dto));
    return out;
  }

  async removeStatementFile(id: string) {
    const repo = this.dataSource.getRepository(FinanceStatementFile);
    const row = await repo.findOne({ where: { id, isDeleted: false } });
    if (!row) throw new NotFoundException('Không có file sao kê');
    row.isDeleted = true;
    await repo.save(row);
    return { success: true, id };
  }
}
