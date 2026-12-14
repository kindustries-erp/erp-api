import { randomUUID } from 'crypto';

import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Brackets, type DataSource, type EntityManager } from 'typeorm';

import { normalizeBranchColumns } from '@/v2/core/cashflow-vouchers-core';

import { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import {
  amountsOf,
  applyStatementChanges,
  statementKey,
  statementWindow,
  vnDateOf,
} from '../helpers/statement-import.helper';
import { LegacyBankTransactionMirrorService } from '../legacy/legacy-bank-transaction-mirror.service';
import {
  parseStatementFiles,
  type ParsedStatementRow,
  type StatementFile,
} from '../legacy/legacy-statement-parsers';
import { ManagementVoucherCodeService } from './management-voucher-code.service';

export const MAX_IMPORT_FILES = 5;

export interface CashflowImportTarget {
  bankAccountId?: string;
  cashBookId?: string;
  /** Chi nhánh gán cho mọi dòng mới; bỏ trống = chưa gán. */
  branchId?: string;
}

export interface CashflowImportResult {
  success: true;
  count: number;
  updatedCount: number;
  skippedCount: number;
  importBatchId: string;
}

const ACCOUNT_SQL = {
  BANK: `SELECT bank_code AS "bankCode", account_number AS "accountNumber"
           FROM erp_bank_accounts WHERE id = $1 AND is_deleted = false`,
  CASH: `SELECT NULL AS "bankCode", NULL AS "accountNumber"
           FROM erp_cash_books WHERE id = $1 AND is_deleted = false`,
} as const;

/** Dòng trong lô còn được dùng ở chỗ khác: không cho rollback để khỏi để lại liên kết treo. */
const BATCH_IN_USE_SQL = `
  SELECT
    (SELECT count(*)::int FROM cashflow_invoice_links l
      WHERE l.cashflow_voucher_id = ANY($1::uuid[]) AND l.is_deleted = false) AS "invoiceLinks",
    (SELECT count(*)::int FROM erp_invoice_voucher_netoff n
      WHERE n.bank_transaction_id = ANY($1::uuid[])) AS "netOffs",
    (SELECT count(*)::int FROM cashflow_vouchers_garage g
      WHERE g.cashflow_management_id = ANY($1::uuid[]) AND g.is_deleted = false) AS "garageVouchers",
    (SELECT count(*)::int FROM journal_entries_finance j
      WHERE j.source_type IN ('BANK', 'CASH') AND j.source_id = ANY($1::uuid[])
        AND j.is_deleted = false AND j.status IN ('PENDING', 'POSTED')) AS "journals"
`;

/**
 * Import sao kê NH / sổ quỹ vào dòng tiền v2 (tối đa 5 file một lần). Khử trùng theo số tham chiếu hoặc
 * thời điểm + số tiền + diễn giải trong cùng tài khoản; dòng đã có thì cập nhật dữ liệu ngân hàng.
 * Mọi dòng ghi đều mirror sang V1 trong cùng transaction. Khóa tài khoản để hai lần import không chạy chồng.
 */
@Injectable()
export class CashflowImportService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly codes: ManagementVoucherCodeService,
    private readonly mirror: LegacyBankTransactionMirrorService,
  ) {}

  async import(
    files: StatementFile[],
    target: CashflowImportTarget,
    userId?: string | null,
  ): Promise<CashflowImportResult> {
    if (!files?.length) throw new BadRequestException('Chưa chọn file sao kê');
    if (files.length > MAX_IMPORT_FILES) {
      throw new BadRequestException(`Tối đa ${MAX_IMPORT_FILES} file mỗi lần`);
    }
    const { bankAccountId, cashBookId, branchId } = target;
    if (!bankAccountId === !cashBookId) {
      throw new BadRequestException(
        'Chọn đúng một trong bankAccountId hoặc cashBookId',
      );
    }
    const sourceType = bankAccountId ? 'BANK' : 'CASH';
    const accountId = (bankAccountId ?? cashBookId) as string;
    const [account] = (await this.dataSource.query(ACCOUNT_SQL[sourceType], [
      accountId,
    ])) as { bankCode: string | null; accountNumber: string | null }[];
    if (!account) {
      throw new BadRequestException('Tài khoản hoặc sổ quỹ không tồn tại');
    }

    const parsed = await parseStatementFiles(files, {
      bankAccountId,
      cashBookId,
      bankCode: account.bankCode?.toUpperCase() || undefined,
      expectedAccountNumber: account.accountNumber ?? undefined,
    });
    const rows = parsed.filter((r) => r.debitAmount > 0 || r.creditAmount > 0);
    if (!rows.length) {
      throw new BadRequestException('Không có giao dịch hợp lệ trong file');
    }

    return this.dataSource.transaction(async (manager) => {
      await this.lockAccount(manager, sourceType, accountId);
      if (branchId) await this.assertBranch(manager, branchId);
      const existing = await this.findExisting(
        manager,
        sourceType,
        accountId,
        rows,
      );
      const importBatchId = randomUUID();
      const reserved = new Set<string>();
      const created: CashflowVoucherManagement[] = [];
      const updated: CashflowVoucherManagement[] = [];
      const seen = new Set<string>();
      let skippedCount = parsed.length - rows.length;

      for (const r of rows) {
        const key = statementKey(r);
        const hit = existing.get(key);
        if (seen.has(key)) {
          skippedCount += 1;
          continue;
        }
        seen.add(key);
        if (hit) {
          if (applyStatementChanges(hit, r, vnDateOf)) updated.push(hit);
          else skippedCount += 1;
          continue;
        }
        const transDate = vnDateOf(r.transactedAt);
        created.push(
          manager.getRepository(CashflowVoucherManagement).create({
            ...r,
            ...amountsOf(r),
            ...normalizeBranchColumns({ branchId: branchId ?? null }),
            debitAmount: r.debitAmount.toFixed(2),
            creditAmount: r.creditAmount.toFixed(2),
            balance: r.balance == null ? null : String(r.balance),
            transDate,
            voucherCode: await this.codes.next(
              manager,
              sourceType,
              transDate,
              reserved,
            ),
            status: 'PAID',
            source: 'IMPORT',
            createdBy: userId ?? null,
            paymentMethod: sourceType === 'BANK' ? 'Chuyển khoản' : 'Tiền mặt',
            partnerName: r.correspondentName,
            sourceType,
            bankAccountId: bankAccountId ?? null,
            cashBookId: cashBookId ?? null,
            importBatchId,
          }),
        );
      }
      if (!created.length && !updated.length) {
        throw new BadRequestException(
          'Mọi giao dịch trong file đã có trong hệ thống và không có thay đổi',
        );
      }
      const repo = manager.getRepository(CashflowVoucherManagement);
      await repo.save([...created, ...updated], { chunk: 100 });
      await this.mirror.mirror(
        manager,
        [...created, ...updated].map((x) => x.id),
      );
      return {
        success: true,
        count: created.length,
        updatedCount: updated.length,
        skippedCount,
        importBatchId,
      };
    });
  }

  /** Xóa mềm cả lô import (và bản V1 qua mirror). Chặn khi lô có dòng đã link hóa đơn, cấn trừ hoặc phiếu garage. */
  rollbackBatch(
    importBatchId: string,
    branchId?: string,
  ): Promise<{ success: true; rolledBackCount: number }> {
    return this.dataSource.transaction(async (manager) => {
      const rows = (await manager.query(
        `SELECT id, ($2::uuid IS NULL OR branch_id = $2 OR $2 = ANY(branch_ids)) AS "inScope"
           FROM cashflow_vouchers_management
          WHERE import_batch_id = $1 AND is_deleted = false
          FOR UPDATE`,
        [importBatchId, branchId ?? null],
      )) as { id: string; inScope: boolean }[];
      if (!rows.length || rows.some((r) => !r.inScope)) {
        throw new NotFoundException('Không có lô import hoặc lô đã rollback');
      }
      const ids = rows.map((r) => r.id);
      const [usage] = (await manager.query(BATCH_IN_USE_SQL, [ids])) as Record<
        'invoiceLinks' | 'netOffs' | 'garageVouchers' | 'journals',
        number
      >[];
      if (usage.invoiceLinks || usage.netOffs || usage.garageVouchers) {
        throw new BadRequestException(
          `Lô có dòng đang dùng (link hóa đơn: ${usage.invoiceLinks}, cấn trừ: ${usage.netOffs}, phiếu garage: ${usage.garageVouchers}). Gỡ liên kết trước khi rollback.`,
        );
      }
      if (usage.journals) {
        throw new BadRequestException(
          `Lô có ${usage.journals} bút toán. Từ chối (chờ duyệt) hoặc hủy (đã ghi sổ) ở Nhật ký chung trước khi rollback.`,
        );
      }
      await manager.query(
        `UPDATE cashflow_vouchers_management SET is_deleted = true, updated_at = now() WHERE id = ANY($1::uuid[])`,
        [ids],
      );
      await this.mirror.mirror(manager, ids);
      return { success: true, rolledBackCount: ids.length };
    });
  }

  private async lockAccount(
    manager: EntityManager,
    sourceType: 'BANK' | 'CASH',
    accountId: string,
  ): Promise<void> {
    const table =
      sourceType === 'BANK' ? 'erp_bank_accounts' : 'erp_cash_books';
    await manager.query(`SELECT id FROM ${table} WHERE id = $1 FOR UPDATE`, [
      accountId,
    ]);
  }

  private async assertBranch(manager: EntityManager, branchId: string) {
    const found = (await manager.query(
      'SELECT id FROM branches_management WHERE id = $1 AND is_deleted = false',
      [branchId],
    )) as unknown[];
    if (!found.length) throw new BadRequestException('Chi nhánh không tồn tại');
  }

  /** Dòng đã có cùng tài khoản trong khoảng ±2 ngày hoặc trùng số tham chiếu, đánh khóa khử trùng. */
  private async findExisting(
    manager: EntityManager,
    sourceType: 'BANK' | 'CASH',
    accountId: string,
    rows: ParsedStatementRow[],
  ): Promise<Map<string, CashflowVoucherManagement>> {
    const { from, to } = statementWindow(rows);
    const refs = [
      ...new Set(rows.map((r) => r.referenceNumber).filter(Boolean)),
    ];
    const qb = manager
      .getRepository(CashflowVoucherManagement)
      .createQueryBuilder('v')
      .where('v.isDeleted = false')
      .andWhere(
        sourceType === 'BANK'
          ? 'v.bankAccountId = :accountId'
          : 'v.cashBookId = :accountId',
        { accountId },
      )
      .andWhere(
        new Brackets((b) => {
          b.where('v.transactedAt BETWEEN :from AND :to', { from, to });
          if (refs.length)
            b.orWhere('v.referenceNumber IN (:...refs)', { refs });
        }),
      );
    const map = new Map<string, CashflowVoucherManagement>();
    for (const row of await qb.getMany()) map.set(statementKey(row), row);
    return map;
  }
}
