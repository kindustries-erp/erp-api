import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';

import {
  type ExportStartResult,
  exportProgressStream,
  formatExportTimestampNoSeconds,
} from '@/v2/core/engines/export-jobs';
import { BankStatementsExportJobsService } from '@/v2/modules/export-jobs-bank-statements';

import type { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import {
  EXPORT_LINKS_SQL,
  EXPORT_LOOKUP_SQL,
  EXPORT_NETOFF_SQL,
} from '../helpers/cashflow-management-export.sql';
import {
  buildStatementExcel,
  type NetOffInvoiceItem,
  type StatementExcelRow,
} from '../helpers/statement-excel';
import {
  CashflowManagementQueryService,
  type CashflowManagementListQuery,
} from './cashflow-management-query.service';

const sourceOf = (q: CashflowManagementListQuery) =>
  q.sourceType === 'BANK' || q.sourceType === 'CASH' ? q.sourceType : undefined;

/** Trần số dòng một file, tránh job nền giữ quá nhiều dữ liệu trong bộ nhớ. */
export const EXPORT_MAX_ROWS = 50000;

interface Lookup {
  id: string;
  bankCode: string | null;
  accountNumber: string | null;
  cashBookName: string | null;
  partnerName: string | null;
  branchNames: string;
}

const dateKey = (d: unknown): number => {
  const t = d ? new Date(d as string).getTime() : NaN;
  return Number.isNaN(t) ? 0 : t;
};

/**
 * Gộp hóa đơn cấn trừ V1 với hóa đơn link tra cứu v2. Hóa đơn có cả hai nguồn chỉ giữ dòng cấn trừ
 * (có số tiền); kết quả sắp theo ngày hóa đơn như V1.
 */
export function mergeInvoiceDetails(
  netOff: NetOffInvoiceItem[],
  links: NetOffInvoiceItem[],
): NetOffInvoiceItem[] {
  const keyOf = (i: NetOffInvoiceItem) =>
    `${i.bankTransactionId}:${i.invoiceId}`;
  const seen = new Set(netOff.map(keyOf));
  const extra = links.filter((l) => !seen.has(keyOf(l)));
  return [...netOff, ...extra].sort(
    (a, b) => dateKey(a.invoiceDate) - dateKey(b.invoiceDate),
  );
}

export function parseSelectedColumns(
  raw?: string[] | string,
): string[] | undefined {
  if (!raw) return undefined;
  if (Array.isArray(raw)) return raw;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.map(String);
  } catch {
    // dạng "a,b,c"
  }
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Tên file như V1: `Sao_ke_<TK>_<thời điểm>.xlsx` / `So_quy_<tên>_<thời điểm>.xlsx`. */
export function exportFileName(
  sourceType: 'BANK' | 'CASH' | undefined,
  label: string | null,
  at: Date,
): string {
  const ts = formatExportTimestampNoSeconds(at);
  if (sourceType === 'CASH') {
    return label
      ? `So_quy_${label.replace(/[^a-zA-Z0-9_À-ỹ-]/g, '_')}_${ts}.xlsx`
      : `So_quy_tat_ca_${ts}.xlsx`;
  }
  return label
    ? `Sao_ke_${label.replace(/[^a-zA-Z0-9_-]/g, '')}_${ts}.xlsx`
    : `Sao_ke_tat_ca_tai_khoan_${ts}.xlsx`;
}

function toExcelRow(
  v: CashflowVoucherManagement,
  l?: Lookup,
): StatementExcelRow {
  return {
    id: v.id,
    transDate: v.transactedAt,
    referenceNumber: v.referenceNumber ?? null,
    description: v.description ?? null,
    debitAmount: v.debitAmount,
    creditAmount: v.creditAmount,
    balance: v.balance ?? null,
    correspondentName: v.correspondentName ?? null,
    correspondentAccount: v.correspondentAccount ?? null,
    correspondentBank: v.correspondentBank ?? null,
    cashflowClassification: v.cashflowClassification ?? null,
    cashflowPurpose: v.cashflowPurpose ?? null,
    note: v.note ?? null,
    bankAccountId: v.bankAccountId ?? null,
    cashBookId: v.cashBookId ?? null,
    bankAccount:
      v.bankAccountId && l?.bankCode
        ? {
            id: v.bankAccountId,
            bankCode: l.bankCode,
            accountNumber: l.accountNumber ?? '',
          }
        : null,
    cashBook:
      v.cashBookId && l?.cashBookName
        ? { id: v.cashBookId, name: l.cashBookName }
        : null,
    partner: l?.partnerName ? { name: l.partnerName } : null,
    branchNames: l?.branchNames ?? '',
  };
}

/**
 * Xuất Excel nền cho dòng tiền v2: lọc như danh sách v2 (đã áp chi nhánh + nguồn theo quyền), dựng file 25 cột
 * bằng builder V1 (qua `legacy/`), chạy trên job `export-jobs-bank-statements` (chung SSE `bank-statement-xlsx-export`).
 */
@Injectable()
export class CashflowManagementExportService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly query: CashflowManagementQueryService,
    private readonly jobs: BankStatementsExportJobsService,
  ) {}

  async start(
    userId: string,
    scoped: CashflowManagementListQuery,
    selected?: string[] | string,
  ): Promise<ExportStartResult> {
    const selectedColumns = parseSelectedColumns(selected);
    const sourceType = sourceOf(scoped);
    const fileName = exportFileName(
      sourceType,
      await this.label(scoped),
      new Date(),
    );
    return this.jobs.startBackgroundExport({
      userId,
      fingerprint: JSON.stringify({
        v: 'v2',
        ...scoped,
        selectedColumns: selectedColumns ? [...selectedColumns].sort() : null,
      }),
      fileName,
      totalUnits: 100,
      dateFrom: scoped.date_from,
      dateTo: scoped.date_to,
      extra: { sourceType: sourceType ?? null, origin: 'v2' },
      producer: (onProgress) =>
        this.produce(scoped, selectedColumns, onProgress),
    });
  }

  history(userId: string, page?: number, pageSize?: number) {
    return this.jobs.listHistoryForUser(userId, page, pageSize);
  }

  file(jobId: string, userId: string) {
    return this.jobs.getReadyFile(jobId, userId);
  }

  /** Luồng SSE tiến độ của đúng user (job dùng chung processId `bank-statement-xlsx-export`). */
  progress(userId: string) {
    return exportProgressStream(this.jobs, userId);
  }

  private async produce(
    scoped: CashflowManagementListQuery,
    selectedColumns: string[] | undefined,
    onProgress: (current: number, total: number, message: string) => void,
  ): Promise<Buffer> {
    onProgress(10, 100, 'Đang truy vấn dữ liệu giao dịch...');
    const rows = await this.query
      .createScopedQuery(scoped)
      .take(EXPORT_MAX_ROWS)
      .getMany();
    const ids = rows.map((r) => r.id);
    onProgress(
      40,
      100,
      `Đã tìm thấy ${rows.length} giao dịch. Đang tải dữ liệu cấn trừ...`,
    );
    const [lookups, netOff, links] = ids.length
      ? await Promise.all([
          this.dataSource.query(EXPORT_LOOKUP_SQL, [ids]) as Promise<Lookup[]>,
          this.dataSource.query(EXPORT_NETOFF_SQL, [ids]) as Promise<
            NetOffInvoiceItem[]
          >,
          this.dataSource.query(EXPORT_LINKS_SQL, [ids]) as Promise<
            NetOffInvoiceItem[]
          >,
        ])
      : [[], [], []];
    const netOffDetails = mergeInvoiceDetails(netOff, links);
    const byId = new Map(lookups.map((l) => [l.id, l]));
    const buffer = await buildStatementExcel({
      sourceType: sourceOf(scoped),
      rows: rows.map((r) => toExcelRow(r, byId.get(r.id))),
      netOffDetails,
      selectedColumns,
      onProgress: (percent, message) => onProgress(percent, 100, message),
    });
    onProgress(100, 100, 'Tạo file hoàn tất!');
    return buffer;
  }

  private async label(q: CashflowManagementListQuery): Promise<string | null> {
    if (q.sourceType === 'CASH' && q.cashBookId) {
      const [r] = (await this.dataSource.query(
        'SELECT name FROM finance_cash_books WHERE id = $1',
        [q.cashBookId],
      )) as { name: string }[];
      return r?.name ?? null;
    }
    if (q.sourceType !== 'CASH' && q.bankAccountId) {
      const [r] = (await this.dataSource.query(
        'SELECT account_number AS "accountNumber" FROM finance_bank_accounts WHERE id = $1',
        [q.bankAccountId],
      )) as { accountNumber: string }[];
      return r?.accountNumber ?? null;
    }
    return null;
  }
}
