import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type {
  DataSource,
  DeepPartial,
  EntityManager,
  EntityTarget,
} from 'typeorm';

import { BranchManagement } from '@/v2/modules/branches-management/entities/branch-management.entity';
import { ChartOfAccount } from '@/v2/modules/chart-of-accounts-management';
import type { CashflowManagementSourceType } from '../entities/cashflow-voucher-management.entity';
import { bookTypeInvoiceFlag } from '../constants/finance-book-type.constants';
import { masterBalancesSql } from '../helpers/cashflow-master.sql';
import {
  type CreateBankAccountDto,
  type CreateCashBookDto,
  FinanceBankAccount,
  FinanceBankAccountBalance,
  FinanceCashBook,
  FinanceCashBookBalance,
  type UpdateBankAccountDto,
  type UpdateCashBookDto,
} from '../entities/finance-masters';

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
  bookType: string;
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
    master: EntityTarget<FinanceBankAccount | FinanceCashBook>;
    balance: EntityTarget<FinanceBankAccountBalance | FinanceCashBookBalance>;
    fk: 'bankAccountId' | 'cashBookId';
    label: string;
  }
> = {
  BANK: {
    master: FinanceBankAccount,
    balance: FinanceBankAccountBalance,
    fk: 'bankAccountId',
    label: 'Tài khoản ngân hàng',
  },
  CASH: {
    master: FinanceCashBook,
    balance: FinanceCashBookBalance,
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
      Object.assign(fields, await this.assertLinks(manager, fields));
      const repo = manager.getRepository(t.master);
      const saved = await repo.save(
        repo.create(
          fields as DeepPartial<FinanceBankAccount | FinanceCashBook>,
        ),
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
      Object.assign(row, fields, await this.assertLinks(manager, fields, row));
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

  /**
   * Tài khoản kế toán và chi nhánh phải còn hiệu lực ở v2. Chỉ kiểm giá trị mới gán, để danh
   * mục đang trỏ giá trị cũ vẫn sửa được. Khóa `FOR SHARE` để không đua với lệnh xóa tài khoản.
   *
   * Danh mục lưu TK gốc: chọn TK con (`<gốc><CN><Y>`) thì phải đúng chi nhánh và Loại sổ của
   * danh mục, rồi được đưa về TK gốc. Vế tiền tự chọn TK con lúc hạch toán.
   */
  private async assertLinks(
    manager: EntityManager,
    next: {
      accountingAccountId?: string | null;
      branchId?: string | null;
      bookType?: string | null;
    },
    current?: {
      accountingAccountId: string | null;
      branchId: string;
      bookType?: string | null;
    },
  ): Promise<{ accountingAccountId?: string }> {
    const { accountingAccountId: accountId, branchId } = next;
    const normalized: { accountingAccountId?: string } = {};
    if (accountId && accountId !== current?.accountingAccountId) {
      const account = await manager.getRepository(ChartOfAccount).findOne({
        where: { id: accountId, isDeleted: false, isActive: true },
        lock: { mode: 'pessimistic_read' },
      });
      if (!account) {
        throw new BadRequestException(
          'Tài khoản kế toán không tồn tại hoặc đã ngừng dùng',
        );
      }
      if (account.baseAccountId) {
        const ownerBranch = branchId ?? current?.branchId ?? null;
        const flag = bookTypeInvoiceFlag(next.bookType ?? current?.bookType);
        if (account.branchId !== ownerBranch || account.invoiceFlag !== flag) {
          throw new BadRequestException(
            `Tài khoản ${account.accountCode} thuộc chi nhánh hoặc loại sổ khác; chọn tài khoản gốc`,
          );
        }
        normalized.accountingAccountId = account.baseAccountId;
      }
    }
    if (branchId && branchId !== current?.branchId) {
      const branch = await manager
        .getRepository(BranchManagement)
        .findOne({ where: { id: branchId, isDeleted: false } });
      if (!branch) throw new BadRequestException('Chi nhánh không tồn tại');
    }
    return normalized;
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
    type Balance = FinanceBankAccountBalance | FinanceCashBookBalance;
    const row: Balance = found ?? repo.create(where as DeepPartial<Balance>);
    row.openingBalance = openingBalance ?? 0;
    await repo.save(row);
  }

  /** Bỏ quan hệ và cờ nội bộ trước khi trả ra API. */
  private plain(row: FinanceBankAccount | FinanceCashBook) {
    const { branch: _b, accountingAccount: _a, isDeleted: _d, ...rest } = row;
    return rest;
  }
}
