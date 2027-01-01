import { Injectable } from '@nestjs/common';

import {
  checkReconciliationGarageCreates,
  isLinkChange,
  joinWarnings,
  type ReconciliationGarageChange,
  type ReconciliationGarageCurrent,
} from '../helpers/reconciliation-garage-changes.helper';
import {
  checkReconciliationGarageManagementLinks,
  freedManagements,
  managementLinkCodes,
} from '../helpers/reconciliation-garage-links.helper';
import type { ReconciliationGarageRowError } from '../helpers/reconciliation-garage-rows.helper';
import { readWorkRows } from '../helpers/reconciliation-garage-work-changes.helper';
import {
  checkWorkDebtRooms,
  checkWorkInvoices,
  workInvoiceKey,
} from '../helpers/reconciliation-garage-work-checks.helper';
import type { WorkParsedRow } from '../helpers/reconciliation-garage-work-parse.helper';
import type { WorkSnapshot } from '../helpers/reconciliation-garage-work.types';
import type { ReconciliationGarageExportSnapshot } from '../helpers/reconciliation-garage.types';
import { ReconciliationGarageDataService } from './reconciliation-garage-data.service';
import { ReconciliationGarageSourcesService } from './reconciliation-garage-sources.service';

/** Đọc sheet Đối soát thành danh sách thay đổi đã kiểm với hệ thống. Chỉ đọc. */
@Injectable()
export class ReconciliationGarageWorkPreviewService {
  constructor(
    private readonly data: ReconciliationGarageDataService,
    private readonly sources: ReconciliationGarageSourcesService,
  ) {}

  async changes(input: {
    snapshot: ReconciliationGarageExportSnapshot & { work: WorkSnapshot };
    rows: WorkParsedRow[];
    current: ReconciliationGarageCurrent;
    userId: string | null;
    /** Trang web: ô sao kê, hóa đơn có sẵn đổi và gỡ được. */
    canEditLinks?: boolean;
  }): Promise<{
    changes: ReconciliationGarageChange[];
    errors: ReconciliationGarageRowError[];
  }> {
    const { snapshot, rows, current, userId, canEditLinks } = input;
    const read = readWorkRows({ snapshot, rows, current, canEditLinks });
    const caseStates = await this.data.caseStates(Object.keys(snapshot.cases));
    const rooms = await this.sources.debtRooms([
      ...read.changes.flatMap((c) => c.draft?.debtLine?.debtId ?? []),
      ...read.invoices.flatMap((r) => r.debt?.id ?? []),
    ]);
    const sized = checkWorkDebtRooms(read.changes, rooms);
    const managements = await this.data.managements([
      ...sized.changes.map((c) => c.draft?.managementCode ?? ''),
      ...managementLinkCodes(sized.changes),
    ]);
    // Tiền đã cấn hóa đơn của phiếu ngoài kỳ mà chưa có phiếu thu chi cũng là tiền đã dùng
    const invoiced = await this.sources.invoicedOnly(
      [...managements.values()].map((m) => m.id),
      Object.keys(snapshot.cases),
    );
    for (const row of managements.values()) {
      row.used_by_others =
        Number(row.used_by_others) + (invoiced.get(row.id) ?? 0);
    }
    const vouchers = await this.data.voucherLinkInfos(
      sized.changes.filter(isLinkChange).map((c) => c.voucherId ?? ''),
    );
    const created = checkReconciliationGarageCreates(sized.changes, {
      cases: snapshot.cases,
      caseStates,
      managements,
      extraErrors: await this.data.commissionErrors(sized.changes),
      freedByCode: freedManagements(sized.changes, vouchers),
    });
    const linked = checkReconciliationGarageManagementLinks(created.changes, {
      managements,
      caseStates,
      usedByCode: created.usedByCode,
      vouchers,
    });
    const invoices = await this.invoices(read.invoices, {
      userId,
      rooms,
      caseStates,
      current,
    });
    return {
      changes: [
        ...linked.changes.map((c) => {
          const over = sized.warnings.get(c.id);
          return over
            ? {
                ...c,
                warning: joinWarnings(over, c.warning ?? null),
                conflict: true,
              }
            : c;
        }),
        ...invoices.changes,
      ],
      errors: [
        ...read.errors,
        ...sized.errors,
        ...created.errors,
        ...linked.errors,
        ...invoices.errors,
      ].map((e) => ({ ...e, sheet: 'WORK' as const })),
    };
  }

  private async invoices(
    requests: ReturnType<typeof readWorkRows>['invoices'],
    ctx: Pick<
      Parameters<typeof checkWorkInvoices>[1],
      'rooms' | 'caseStates' | 'current'
    > & { userId: string | null },
  ) {
    if (!requests.length) return { changes: [], errors: [] };
    const { invoices: allowed } = await this.sources.access(ctx.userId);
    const edits = requests.filter((r) => r.replaces);
    const uses = allowed
      ? await this.sources.invoiceUses(
          edits.map((r) => ({
            caseId: r.caseId,
            invoiceId: r.replaces!.invoiceId,
            debtId: r.debt?.id ?? null,
          })),
        )
      : [];
    return checkWorkInvoices(requests, {
      ...ctx,
      uses: new Map(
        edits.flatMap((r, i) => {
          const use = uses[i];
          return use ? [[r.rowNumber, use] as const] : [];
        }),
      ),
      allowed,
      matches: allowed
        ? await this.sources.findInvoices(
            requests.filter((r) => r.code).map(workInvoiceKey),
          )
        : new Map(),
      linked: await this.data.linkedInvoices([
        ...new Set(requests.map((r) => r.caseId)),
      ]),
    });
  }
}
