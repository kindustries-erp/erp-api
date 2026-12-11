import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type {
  DataSource,
  DeepPartial,
  EntityManager,
  EntityTarget,
} from 'typeorm';

import type { CashflowManagementSourceType } from '../entities/cashflow-voucher-management.entity';
import { masterBalancesSql } from '../helpers/cashflow-master.sql';
import {
  type CreateBankAccountDto,
  type CreateCashBookDto,
  ErpBankAccount,
  ErpBankAccountBalance,
  ErpCashBook,
  ErpCashBookBalance,
  type UpdateBankAccountDto,
  type UpdateCashBookDto,
} from '../legacy/legacy-cashflow-masters';

export interface CashflowMasterPeriod {
  branchId?: string;
  startDate?: string;
  endDate?: string;
}

/** Một tài khoản NH / sổ quỹ kèm số dư theo kỳ (tính từ dòng tiền v2). */
export interface CashflowMasterRow {
  id: string;
  branchId: string;
  branchName: string | null;
  accountingAccountId: string | null;
  currency: string;
  isActive: boolean;
  periodDate: string | null;
  openingBalance: number;
  totalCredit: number;
  totalDebit: number;
  netChange: number;
  currentBalance: number;
  lastUploadDate: Date | null;
  lastStatementDate: Date | null;
  [field: string]: unknown;
}

type MasterDto = CreateBankAccountDto | CreateCashBookDto;
type MasterPatch = UpdateBankAccountDto | UpdateCashBookDto;

const TARGETS: Record<
  CashflowManagementSourceType,
  {
    master: EntityTarget<ErpBankAccount | ErpCashBook>;
    balance: EntityTarget<ErpBankAccountBalance | ErpCashBookBalance>;
    fk: 'bankAccountId' | 'cashBookId';
    label: string;
  }
> = {
  BANK: {
    master: ErpBankAccount,
    balance: ErpBankAccountBalance,
    fk: 'bankAccountId',
    label: 'Tài khoản ngân hàng',
  },
  CASH: {
    master: ErpCashBook,
    balance: ErpCashBookBalance,
    fk: 'cashBookId',
    label: 'Sổ quỹ',
  },
};

const day = (v?: string) => (v ? v.slice(0, 10) : null);

/**
 * Danh mục tài khoản NH / sổ quỹ của dòng tiền v2. Dùng chung bảng với V1 (qua `legacy/`), nhưng số dư
 * theo kỳ tính trên `cashflow_vouchers_management` theo ngày VN, một truy vấn cho cả danh sách.
 */
@Injectable()
export class CashflowMasterService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(
    kind: CashflowManagementSourceType,
    period: CashflowMasterPeriod = {},
  ): Promise<CashflowMasterRow[]> {
    const rows = (await this.dataSource.query(masterBalancesSql(kind), [
      period.branchId ?? null,
      day(period.startDate),
      day(period.endDate),
    ])) as CashflowMasterRow[];
    return rows.map((r) => {
      const netChange = r.totalCredit - r.totalDebit;
      return { ...r, netChange, currentBalance: r.openingBalance + netChange };
    });
  }

  /** Tạo danh mục; có `periodDate` thì ghi luôn số dư đầu kỳ. */
  create(kind: CashflowManagementSourceType, dto: MasterDto) {
    const { openingBalance, periodDate, ...fields } = dto;
    return this.dataSource.transaction(async (manager) => {
      const t = TARGETS[kind];
      const repo = manager.getRepository(t.master);
      const saved = await repo.save(
        repo.create(fields as DeepPartial<ErpBankAccount | ErpCashBook>),
      );
      if (periodDate) {
        await this.upsertOpening(
          manager,
          kind,
          saved.id,
          periodDate,
          openingBalance,
        );
      }
      return this.plain(saved);
    });
  }

  /** Sửa danh mục; có `periodDate` thì tạo hoặc cập nhật số dư của kỳ đó. */
  update(kind: CashflowManagementSourceType, id: string, dto: MasterPatch) {
    const { openingBalance, periodDate, ...fields } = dto;
    return this.dataSource.transaction(async (manager) => {
      const row = await this.load(manager, kind, id);
      Object.assign(row, fields);
      const saved = await manager.getRepository(TARGETS[kind].master).save(row);
      if (periodDate) {
        await this.upsertOpening(manager, kind, id, periodDate, openingBalance);
      }
      return this.plain(saved);
    });
  }

  /** Xóa mềm. */
  remove(kind: CashflowManagementSourceType, id: string) {
    return this.dataSource.transaction(async (manager) => {
      const row = await this.load(manager, kind, id);
      row.isDeleted = true;
      await manager.getRepository(TARGETS[kind].master).save(row);
      return { success: true, id };
    });
  }

  private async load(
    manager: EntityManager,
    kind: CashflowManagementSourceType,
    id: string,
  ) {
    const t = TARGETS[kind];
    const row = await manager.getRepository(t.master).findOne({
      where: { id, isDeleted: false },
      lock: { mode: 'pessimistic_write' },
    });
    if (!row) throw new NotFoundException(`${t.label} không tồn tại`);
    return row;
  }

  private async upsertOpening(
    manager: EntityManager,
    kind: CashflowManagementSourceType,
    ownerId: string,
    periodDate: string,
    openingBalance?: number,
  ): Promise<void> {
    const t = TARGETS[kind];
    const repo = manager.getRepository(t.balance);
    const where = {
      [t.fk]: ownerId,
      periodDate: new Date(periodDate),
      isDeleted: false,
    };
    const found = await repo.findOne({ where: where as never });
    type Balance = ErpBankAccountBalance | ErpCashBookBalance;
    const row: Balance = found ?? repo.create(where as DeepPartial<Balance>);
    row.openingBalance = openingBalance ?? 0;
    await repo.save(row);
  }

  /** Bỏ quan hệ và cờ nội bộ trước khi trả ra API. */
  private plain(row: ErpBankAccount | ErpCashBook) {
    const { branch: _b, accountingAccount: _a, isDeleted: _d, ...rest } = row;
    return rest;
  }
}
