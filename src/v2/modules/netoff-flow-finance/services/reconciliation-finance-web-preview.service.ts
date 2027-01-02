import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  diffReconciliation,
  reconLinkKey,
  type ReconRowError,
  type ReconUploadedRow,
  withCounts,
} from '@/v2/core/engines/reconciliation';
import { MAX_NETOFF_BATCH_LINES } from '@/v2/core/flows/netoff';

import {
  type InvoicePurpose,
  InvoicePurposeService,
} from '@/v2/modules/posting-rules-finance/services/invoice-purpose.service';

import { ReconciliationBatchFinance } from '../entities/reconciliation-batch-finance.entity';
import {
  describeWith,
  toNetoffCommand,
} from '../helpers/reconciliation-finance-changes.helper';
import {
  garageLockMessage,
  readFinanceDraft,
} from '../helpers/reconciliation-finance-web-draft.rules';
import type {
  FinanceWebData,
  FinanceWebOption,
  FinanceWebSnapshot,
} from '../helpers/reconciliation-finance-web.types';
import type {
  ReconPairRow,
  ReconStoredChange,
} from '../helpers/reconciliation-finance.types';
import { NetoffFlowCommandService } from './netoff-flow-command.service';
import { ReconciliationFinanceBatchService } from './reconciliation-finance-batch.service';
import { ReconciliationFinanceDataService } from './reconciliation-finance-data.service';

export interface FinanceWebPreview {
  batchId: string;
  changes: ReconStoredChange[];
  errors: ReconRowError[];
  /** Số hàng trong `changes`, `errors` → khóa nháp. */
  draftKeys: Record<string, string>;
}

const labels = (options: FinanceWebOption[]) =>
  new Map(options.map((o) => [o.id, o.label]));

/** Kiểm nháp với hệ thống và lưu lô chờ áp dụng. Không ghi số liệu nghiệp vụ. */
@Injectable()
export class ReconciliationFinanceWebPreviewService {
  constructor(
    @InjectRepository(ReconciliationBatchFinance)
    private readonly batches: Repository<ReconciliationBatchFinance>,
    private readonly data: ReconciliationFinanceDataService,
    private readonly flow: NetoffFlowCommandService,
    private readonly lifecycle: ReconciliationFinanceBatchService,
    private readonly purposes: InvoicePurposeService,
  ) {}

  /** `visible` lọc các dòng tiền còn trong hệ thống mà người gọi được xem. */
  async preview(
    session: ReconciliationBatchFinance,
    visible: (ids: string[]) => Promise<Set<string>>,
  ): Promise<FinanceWebPreview> {
    const { web } = session.snapshot as unknown as FinanceWebSnapshot;
    const draft = session.draft ?? [];
    const purposes = draft.some((d) => d.kind === 'INVOICE')
      ? await this.purposes.list()
      : [];
    const read = readFinanceDraft(web, draft, purposes);
    if (!read.uploaded.length && !read.errors.length) {
      throw new BadRequestException('Chưa điền ô nào');
    }
    const invoices = new Set(
      draft.flatMap((d) => (d.kind === 'INVOICE' ? [d.invoiceId] : [])),
    );
    const { rows, errors } = await this.allowed(
      read.uploaded,
      invoices,
      visible,
    );
    errors.push(...read.errors);
    const ids = [...new Set(rows.map((r) => r.entityId))];
    const { current, pairs } = await this.data.current(ids);
    const gone = rows.filter(
      (r) => invoices.has(r.entityId) && !current.fields.has(r.entityId),
    );
    errors.push(
      ...gone.map(({ rowNumber }) => ({
        rowNumber,
        message: 'Hóa đơn không còn trong hệ thống',
      })),
    );
    const diff = diffReconciliation({
      snapshot: read.snapshot,
      uploaded: rows.filter((r) => !gone.includes(r)),
      current,
    });
    errors.push(...diff.errors);
    const changes = this.describe(diff.changes, web, purposes);
    errors.push(...(await this.netoffErrors(changes, pairs)));
    errors.sort((a, b) => a.rowNumber - b.rowNumber);

    const batch = await this.batches.save(
      this.batches.create({
        kind: 'UPLOAD',
        channel: 'WEB',
        status: 'PREVIEWED',
        parentId: session.id,
        sourceType: session.sourceType,
        accountId: null,
        branchId: session.branchId,
        dateFrom: session.dateFrom,
        dateTo: session.dateTo,
        snapshot: { rows, errors, draftKeys: read.draftKeys } as never,
        changes,
        ...withCounts(changes),
        actorId: session.actorId,
      }),
    );
    // Lô chờ cũ của cùng phiên không còn dùng: chỉ lô mới nhất được áp.
    await this.lifecycle.discardSiblings(this.batches.manager, batch);
    return { batchId: batch.id, changes, errors, draftKeys: read.draftKeys };
  }

  /** Bỏ dòng tiền không còn được xem và cặp mới bị phiếu garage giữ sau lúc mở phiên. */
  private async allowed(
    uploaded: ReconUploadedRow[],
    invoices: ReadonlySet<string>,
    visible: (ids: string[]) => Promise<Set<string>>,
  ): Promise<{ rows: ReconUploadedRow[]; errors: ReconRowError[] }> {
    const ids = [...new Set(uploaded.map((r) => r.entityId))].filter(
      (id) => !invoices.has(id),
    );
    const seen = await visible(ids);
    const garage = await this.data.garagePairs(ids);
    const errors: ReconRowError[] = [];
    const rows = uploaded.filter((row) => {
      if (invoices.has(row.entityId)) return true;
      const lock =
        row.linkId && garage.get(reconLinkKey(row.entityId, row.linkId));
      const message = !seen.has(row.entityId)
        ? 'Dòng tiền không còn trong hệ thống'
        : lock
          ? garageLockMessage(lock.caseCode)
          : null;
      if (message) errors.push({ rowNumber: row.rowNumber, message });
      return !message;
    });
    return { rows, errors };
  }

  private describe(
    changes: Parameters<typeof describeWith>[0],
    web: FinanceWebData,
    purposes: InvoicePurpose[],
  ): ReconStoredChange[] {
    const codes = new Map(web.sources.map((s) => [s.id, s.code]));
    return describeWith(changes, {
      entity: (id) => codes.get(id),
      invoices: new Map(
        web.invoices.map((i) => [
          i.id,
          [i.code, i.party].filter(Boolean).join(' · '),
        ]),
      ),
      partners: labels(web.partners),
      branches: labels(web.branches),
      invoicePurposes: new Map(purposes.map((p) => [p.id, p.name])),
    });
  }

  /** Chạy thử phần cấn trừ qua lõi để báo vượt số còn lại, khoản vay... ngay ở màn xem trước. */
  private async netoffErrors(
    changes: ReconStoredChange[],
    pairs: Map<string, ReconPairRow>,
  ): Promise<ReconRowError[]> {
    const command = toNetoffCommand(
      changes.filter((c) => !c.conflict),
      pairs,
      (c) => Number(c.after),
    );
    if (!command.lines.length && !command.reversalIds.length) return [];
    const { issues } = await this.flow.apply(
      command,
      { actorId: null, idempotencyKey: null, dryRun: true, note: null },
      { maxLines: MAX_NETOFF_BATCH_LINES },
    );
    return issues.map(({ rowNumber, message }) => {
      // `rowNumber` của lõi là thứ tự dòng trong lệnh, đổi về mục nháp.
      const line = rowNumber ? command.lines[rowNumber - 1] : undefined;
      const change = changes.find(
        (c) => c.entityId === line?.sourceId && c.linkId === line.targetId,
      );
      return { rowNumber: change?.rowNumber ?? 0, message };
    });
  }
}
