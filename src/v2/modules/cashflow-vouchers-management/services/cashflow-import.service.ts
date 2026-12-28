import { randomUUID } from 'crypto';

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';

import { normalizeBranchColumns } from '@/v2/core/data/cashflow-vouchers';
import { FileOwnerType } from '@/v2/core/platform/file-attachments';

import { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import { FinanceImportBatch } from '../entities/finance-import-batch.entity';
import { MASTER_TABLES } from '../helpers/cashflow-master.sql';
import {
  amountsOf,
  applyStatementChanges,
  vnDateOf,
} from '../helpers/statement-import.helper';
import type { StatementFile } from '../helpers/statement-parsers';
import type { ParsedStatementFile } from '../import/statement.types';
import {
  planImport,
  type PlannedRow,
} from '../import/statement-import.planner';
import {
  CashflowImportReaderService,
  type CashflowImportTarget,
  type ImportAccount,
} from './cashflow-import-reader.service';
import { ManagementVoucherCodeService } from './management-voucher-code.service';

export interface CashflowImportResult {
  success: true;
  count: number;
  updatedCount: number;
  skippedCount: number;
  /** Số dòng nghi trùng vẫn được ghi (người dùng đã chọn, hoặc client không gửi `skipKeys`). */
  suspectCount: number;
  importBatchId: string;
}

/** File mẫu có dòng sai thì dừng cả lần import, không ghi một phần. */
function assertNoErrors(files: ParsedStatementFile[]): void {
  const errors = files.flatMap((f) =>
    f.issues
      .filter((i) => i.severity === 'error')
      .map((i) => `${f.fileName}, dòng ${i.row}: ${i.message}`),
  );
  if (errors.length) {
    const more = errors.length > 5 ? ` (và ${errors.length - 5} lỗi khác)` : '';
    throw new BadRequestException(errors.slice(0, 5).join('; ') + more);
  }
}

/** Dòng trong lô còn được dùng ở chỗ khác: không cho rollback để khỏi để lại liên kết treo. */
const BATCH_IN_USE_SQL = `
  SELECT
    (SELECT count(*)::int FROM cashflow_invoice_links l
      WHERE l.cashflow_voucher_id = ANY($1::uuid[]) AND l.is_deleted = false) AS "invoiceLinks",
    (SELECT count(*)::int FROM finance_netoff_allocations a
      WHERE a.source_type = 'CASHFLOW' AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL
        AND a.source_id = ANY($1::uuid[])) AS "netOffs",
    (SELECT count(*)::int FROM cashflow_vouchers_garage g
      WHERE g.cashflow_management_id = ANY($1::uuid[]) AND g.is_deleted = false) AS "garageVouchers",
    (SELECT count(DISTINCT f.owner_id)::int FROM file_attachments f
      WHERE f.owner_type = '${FileOwnerType.CASHFLOW_MANAGEMENT_VOUCHER}' AND f.owner_id = ANY($1::uuid[])
        AND f.is_deleted = false) AS "attachments",
    (SELECT count(*)::int FROM journal_entries_finance j
      WHERE j.source_type IN ('BANK', 'CASH') AND j.source_id = ANY($1::uuid[])
        AND j.is_deleted = false AND j.status IN ('PENDING', 'POSTED')) AS "journals"
`;

/**
 * Import sao kê NH / sổ quỹ vào dòng tiền v2 (tối đa 5 file một lần). Việc ghi dòng nào do `planImport` quyết định,
 * tính lại trong transaction sau khi khóa tài khoản nên hai lần import không chạy chồng và không tin dữ liệu client.
 */
@Injectable()
export class CashflowImportService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly codes: ManagementVoucherCodeService,
    private readonly reader: CashflowImportReaderService,
  ) {}

  async import(
    files: StatementFile[],
    target: CashflowImportTarget,
    userId?: string | null,
    skipKeys: string[] = [],
  ): Promise<CashflowImportResult> {
    const read = await this.reader.read(files, target);
    assertNoErrors(read.files);
    const rows = read.rows.flat();
    if (!rows.length) {
      throw new BadRequestException('Không có giao dịch hợp lệ trong file');
    }

    return this.dataSource.transaction(async (manager) => {
      await this.codes.lockSeries(manager, read.account.sourceType);
      await this.lockAccount(manager, read.account);
      if (target.branchId) await this.assertBranch(manager, target.branchId);
      const plan = planImport(
        read.rows,
        await this.reader.findExisting(manager, read.account, rows),
      );
      const kept = this.applySkips(plan, skipKeys);
      const importBatchId = randomUUID();
      const updated = kept.flatMap((p) => {
        if (p.status !== 'UPDATE' || !p.existing) return [];
        applyStatementChanges(p.existing, p.row, vnDateOf);
        return [p.existing];
      });
      const toCreate = kept.filter(
        (p) => p.status === 'NEW' || p.status === 'SUSPECT',
      );
      if (!toCreate.length && !updated.length) {
        throw new BadRequestException(
          skipKeys.length
            ? 'Không còn giao dịch nào để ghi sau khi bỏ qua các dòng đã chọn'
            : 'Mọi giao dịch trong file đã có trong hệ thống và không có thay đổi',
        );
      }
      const created = await this.build(manager, toCreate, {
        account: read.account,
        branchId: target.branchId,
        userId,
        importBatchId,
      });
      await this.save(manager, [...created, ...updated]);

      const dates = rows.map((r) => vnDateOf(r.transactedAt)).sort();
      const skippedCount =
        read.emptyCount + plan.length - created.length - updated.length;
      await manager.getRepository(FinanceImportBatch).insert({
        id: importBatchId,
        sourceType: read.account.sourceType,
        bankAccountId: target.bankAccountId ?? null,
        cashBookId: target.cashBookId ?? null,
        branchId: target.branchId ?? null,
        createdCount: created.length,
        updatedCount: updated.length,
        skippedCount,
        dateFrom: dates[0],
        dateTo: dates[dates.length - 1],
        createdBy: userId ?? null,
      });
      return {
        success: true,
        count: created.length,
        updatedCount: updated.length,
        skippedCount,
        suspectCount: toCreate.filter((p) => p.status === 'SUSPECT').length,
        importBatchId,
      };
    });
  }

  /** Xóa mềm cả lô import. Chặn khi lô có dòng đã link hóa đơn, cấn trừ, phiếu garage hoặc có tệp đính kèm. */
  rollbackBatch(
    importBatchId: string,
    branchId?: string,
    userId?: string | null,
  ): Promise<{ success: true; rolledBackCount: number }> {
    return this.dataSource.transaction(async (manager) => {
      const rows = (await manager.query(
        `SELECT id, ($2::uuid IS NULL OR branch_id = $2 OR $2 = ANY(branch_ids)) AS "inScope"
           FROM cashflow_vouchers_management
          WHERE import_batch_id = $1 AND is_deleted = false
          FOR UPDATE`,
        [importBatchId, branchId ?? null],
      )) as { id: string; inScope: boolean }[];
      if (!rows.length) await this.assertHasCreatedRows(manager, importBatchId);
      if (!rows.length || rows.some((r) => !r.inScope)) {
        throw new NotFoundException('Không có lô import hoặc lô đã rollback');
      }
      const ids = rows.map((r) => r.id);
      const [usage] = (await manager.query(BATCH_IN_USE_SQL, [ids])) as Record<
        | 'invoiceLinks'
        | 'netOffs'
        | 'garageVouchers'
        | 'attachments'
        | 'journals',
        number
      >[];
      if (usage.invoiceLinks || usage.netOffs || usage.garageVouchers) {
        throw new BadRequestException(
          `Lô có dòng đang dùng (link hóa đơn: ${usage.invoiceLinks}, cấn trừ: ${usage.netOffs}, phiếu garage: ${usage.garageVouchers}). Gỡ liên kết trước khi rollback.`,
        );
      }
      if (usage.attachments) {
        throw new BadRequestException(
          `Lô có ${usage.attachments} dòng đang có tệp đính kèm. Xóa tệp trước khi rollback.`,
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
      await manager.query(
        `UPDATE finance_import_batches SET rolled_back_at = now(), rolled_back_by = $2
          WHERE id = $1 AND rolled_back_at IS NULL`,
        [importBatchId, userId ?? null],
      );
      return { success: true, rolledBackCount: ids.length };
    });
  }

  /** Lần import chỉ cập nhật dòng cũ thì không có dòng nào để xóa: nói rõ, không báo là đã rollback. */
  private async assertHasCreatedRows(
    manager: EntityManager,
    importBatchId: string,
  ): Promise<void> {
    const [batch] = (await manager.query(
      `SELECT (rolled_back_at IS NULL AND created_count = 0) AS "onlyUpdated"
         FROM finance_import_batches WHERE id = $1`,
      [importBatchId],
    )) as { onlyUpdated: boolean }[];
    if (batch?.onlyUpdated) {
      throw new BadRequestException(
        'Lần import này chỉ cập nhật dòng đã có, không có dòng mới để hoàn tác',
      );
    }
  }

  /** Bỏ các dòng người dùng không chọn. Khóa không còn trong kế hoạch nghĩa là dữ liệu đã đổi từ lúc kiểm tra. */
  private applySkips(plan: PlannedRow[], skipKeys: string[]): PlannedRow[] {
    if (!skipKeys.length) return plan;
    const skip = new Set(skipKeys);
    const known = new Set(plan.map((p) => p.key));
    if (skipKeys.some((key) => !known.has(key))) {
      throw new ConflictException(
        'Dữ liệu đã thay đổi từ lúc kiểm tra, vui lòng kiểm tra lại file',
      );
    }
    return plan.filter((p) => !skip.has(p.key));
  }

  private async build(
    manager: EntityManager,
    rows: PlannedRow[],
    ctx: {
      account: ImportAccount;
      branchId?: string;
      userId?: string | null;
      importBatchId: string;
    },
  ): Promise<CashflowVoucherManagement[]> {
    const { sourceType, id: accountId } = ctx.account;
    const repo = manager.getRepository(CashflowVoucherManagement);
    const reserved = new Set<string>();
    const out: CashflowVoucherManagement[] = [];
    for (const { row, key } of rows) {
      const { rowNumber: _rowNumber, ...data } = row;
      const transDate = vnDateOf(row.transactedAt);
      out.push(
        repo.create({
          ...data,
          ...amountsOf(row),
          ...normalizeBranchColumns({ branchId: ctx.branchId ?? null }),
          debitAmount: row.debitAmount.toFixed(2),
          creditAmount: row.creditAmount.toFixed(2),
          balance: row.balance == null ? null : String(row.balance),
          transDate,
          voucherCode: await this.codes.next(
            manager,
            sourceType,
            transDate,
            reserved,
          ),
          status: 'PAID',
          source: 'IMPORT',
          createdBy: ctx.userId ?? null,
          paymentMethod: sourceType === 'BANK' ? 'Chuyển khoản' : 'Tiền mặt',
          partnerName: row.correspondentName,
          sourceType,
          bankAccountId: sourceType === 'BANK' ? accountId : null,
          cashBookId: sourceType === 'CASH' ? accountId : null,
          importBatchId: ctx.importBatchId,
          dedupeKey: key,
        }),
      );
    }
    return out;
  }

  private async save(
    manager: EntityManager,
    rows: CashflowVoucherManagement[],
  ): Promise<void> {
    try {
      await manager
        .getRepository(CashflowVoucherManagement)
        .save(rows, { chunk: 100 });
    } catch (error) {
      // Lớp chặn cuối ở DB: import chạy song song trùng khóa sao kê.
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException(
          'Sao kê đang được nhập ở nơi khác, vui lòng thử lại',
        );
      }
      throw error;
    }
  }

  private async lockAccount(
    manager: EntityManager,
    { sourceType, id }: ImportAccount,
  ): Promise<void> {
    const { table } = MASTER_TABLES[sourceType];
    await manager.query(`SELECT id FROM ${table} WHERE id = $1 FOR UPDATE`, [
      id,
    ]);
  }

  private async assertBranch(manager: EntityManager, branchId: string) {
    const found = (await manager.query(
      'SELECT id FROM branches_management WHERE id = $1 AND is_deleted = false',
      [branchId],
    )) as unknown[];
    if (!found.length) throw new BadRequestException('Chi nhánh không tồn tại');
  }
}
