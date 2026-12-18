import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Brackets, type DataSource, type EntityManager } from 'typeorm';

import {
  CashflowVoucherManagement,
  type CashflowManagementSourceType,
} from '../entities/cashflow-voucher-management.entity';
import { MASTER_TABLES } from '../helpers/cashflow-master.sql';
import { statementWindow } from '../helpers/statement-import.helper';
import {
  parseStatementFiles,
  type StatementFile,
} from '../helpers/statement-parsers';
import type {
  ParsedStatementFile,
  ParsedStatementRow,
} from '../import/statement.types';
import type { SystemBalance } from '../import/statement-balance-check';

export const MAX_IMPORT_FILES = 5;

export interface CashflowImportTarget {
  bankAccountId?: string;
  cashBookId?: string;
  /** Chi nhánh gán cho mọi dòng mới; bỏ trống = chưa gán. */
  branchId?: string;
}

export interface ImportAccount {
  sourceType: CashflowManagementSourceType;
  id: string;
  bankCode: string | null;
  accountNumber: string | null;
  label: string;
}

export interface StatementRead {
  account: ImportAccount;
  files: ParsedStatementFile[];
  /** Dòng có số tiền, theo từng file (cùng thứ tự `files`). */
  rows: ParsedStatementRow[][];
  /** Dòng không có số tiền, không ghi. */
  emptyCount: number;
}

const ACCOUNT_SQL = {
  BANK: `SELECT bank_code AS "bankCode", account_number AS "accountNumber",
                trim(concat_ws(' ', bank_name, account_number)) AS label
           FROM finance_bank_accounts WHERE id = $1 AND is_deleted = false`,
  CASH: `SELECT NULL AS "bankCode", NULL AS "accountNumber", name AS label
           FROM finance_cash_books WHERE id = $1 AND is_deleted = false`,
} as const;

/** Phần đọc dùng chung cho xem trước và import: tài khoản, nội dung file, dòng đã có, số dư tự cộng. */
@Injectable()
export class CashflowImportReaderService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async account(target: CashflowImportTarget): Promise<ImportAccount> {
    const { bankAccountId, cashBookId } = target;
    if (!bankAccountId === !cashBookId) {
      throw new BadRequestException(
        'Chọn đúng một trong bankAccountId hoặc cashBookId',
      );
    }
    const sourceType = bankAccountId ? 'BANK' : 'CASH';
    const id = (bankAccountId ?? cashBookId) as string;
    const [found] = (await this.dataSource.query(ACCOUNT_SQL[sourceType], [
      id,
    ])) as Pick<ImportAccount, 'bankCode' | 'accountNumber' | 'label'>[];
    if (!found) {
      throw new BadRequestException('Tài khoản hoặc sổ quỹ không tồn tại');
    }
    return { sourceType, id, ...found };
  }

  async read(
    files: StatementFile[],
    target: CashflowImportTarget,
  ): Promise<StatementRead> {
    if (!files?.length) throw new BadRequestException('Chưa chọn file sao kê');
    if (files.length > MAX_IMPORT_FILES) {
      throw new BadRequestException(`Tối đa ${MAX_IMPORT_FILES} file mỗi lần`);
    }
    const account = await this.account(target);
    const parsed = await parseStatementFiles(files, {
      bankAccountId: target.bankAccountId,
      cashBookId: target.cashBookId,
      bankCode: account.bankCode?.toUpperCase() || undefined,
      expectedAccountNumber: account.accountNumber ?? undefined,
    });
    const rows = parsed.map((f) =>
      f.rows.filter((r) => r.debitAmount > 0 || r.creditAmount > 0),
    );
    const total = parsed.reduce((sum, f) => sum + f.rows.length, 0);
    return {
      account,
      files: parsed,
      rows,
      emptyCount: total - rows.flat().length,
    };
  }

  /** Dòng đã có cùng tài khoản trong khoảng ±2 ngày hoặc trùng số tham chiếu. */
  findExisting(
    manager: EntityManager,
    account: ImportAccount,
    rows: ParsedStatementRow[],
  ): Promise<CashflowVoucherManagement[]> {
    if (!rows.length) return Promise.resolve([]);
    const { from, to } = statementWindow(rows);
    const refs = [
      ...new Set(rows.map((r) => r.referenceNumber).filter(Boolean)),
    ];
    return manager
      .getRepository(CashflowVoucherManagement)
      .createQueryBuilder('v')
      .where('v.isDeleted = false')
      .andWhere(
        account.sourceType === 'BANK'
          ? 'v.bankAccountId = :accountId'
          : 'v.cashBookId = :accountId',
        { accountId: account.id },
      )
      .andWhere(
        new Brackets((b) => {
          b.where('v.transactedAt BETWEEN :from AND :to', { from, to });
          if (refs.length)
            b.orWhere('v.referenceNumber IN (:...refs)', { refs });
        }),
      )
      .orderBy('v.transactedAt', 'ASC')
      .addOrderBy('v.id', 'ASC')
      .getMany();
  }

  /** Số dư đầu kỳ sớm nhất + phát sinh tới `at`, cùng cách tính với danh sách tài khoản. `null` khi chưa nhập đầu kỳ. */
  async systemBalance(
    account: ImportAccount,
    at: Date,
  ): Promise<SystemBalance | null> {
    const { balanceTable, fk } = MASTER_TABLES[account.sourceType];
    const [found] = (await this.dataSource.query(
      `SELECT to_char(b.period_date, 'YYYY-MM-DD') AS "periodDate",
              (b.opening_balance + COALESCE((
                SELECT SUM(v.credit_amount - v.debit_amount)
                  FROM cashflow_vouchers_management v
                 WHERE v.${fk} = $1 AND v.is_deleted = false
                   AND v.trans_date >= b.period_date AND v.transacted_at <= $2), 0))::float8 AS amount
         FROM ${balanceTable} b
        WHERE b.${fk} = $1 AND b.is_deleted = false
        ORDER BY b.period_date ASC
        LIMIT 1`,
      [account.id, at],
    )) as SystemBalance[];
    return found ?? null;
  }
}
