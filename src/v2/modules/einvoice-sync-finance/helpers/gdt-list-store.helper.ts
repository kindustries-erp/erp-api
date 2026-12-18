import { BadRequestException, Logger } from '@nestjs/common';

import {
  clampWindowDays,
  formatInvoiceProgressRef,
  GDT_WINDOW_DEFAULT_DAYS,
  GdtPortalClient,
  GdtSession,
} from '@/v2/core/engines/einvoice-gdt';

import type { EinvoiceBranchResolver } from '../services/einvoice-branch-resolver.service';
import type {
  SyncRangeInput,
  SyncRangeResult,
} from '../services/einvoice-gdt-sync.service';
import type {
  EinvoiceInvoiceStore,
  IdentityConflict,
} from '../services/einvoice-invoice-store.service';
import type { EinvoiceSyncRunReporter } from '../services/einvoice-sync-run-reporter';

export interface ListStoreDeps {
  client: GdtPortalClient;
  branches: EinvoiceBranchResolver;
  store: EinvoiceInvoiceStore;
  logger: Logger;
}

export interface ListStoreOutcome {
  result: SyncRangeResult;
  pendingIds: string[];
  session: GdtSession;
}

/**
 * Kéo danh sách theo cửa sổ ngày rồi upsert từng dòng (mỗi dòng một transaction + mirror),
 * phát dòng terminal `list`/`store` cho từng hóa đơn. Tách khỏi `EinvoiceGdtSyncService`.
 */
export async function listAndStoreRange(
  deps: ListStoreDeps,
  input: SyncRangeInput,
  session: GdtSession,
  run: EinvoiceSyncRunReporter,
): Promise<ListStoreOutcome> {
  const { direction } = input;
  const windowDays = clampWindowDays(
    Number(process.env.GDT_QUERY_WINDOW_DAYS ?? GDT_WINDOW_DEFAULT_DAYS),
  );
  const list = await deps.client.listInvoices({
    direction,
    dateFrom: input.dateFrom,
    dateTo: input.dateTo,
    windowDays,
    session,
    onProgress: ({ pagesFetched, windowLabel }) =>
      run.line({
        stage: 'list',
        total: 0,
        current: pagesFetched,
        message: `Đang lấy danh sách hóa đơn (${windowLabel}, trang ${pagesFetched})...`,
      }),
  });
  if (list.failedSegments.length > 0)
    run.line({
      stage: 'list',
      level: 'warn',
      message: `Cổng báo lỗi ở ${list.failedSegments.length} phần: ${list.failedSegments.slice(0, 3).join('; ')}`,
    });
  if (
    list.rawItems.length === 0 &&
    list.succeededRequests === 0 &&
    list.failedSegments.length > 0
  ) {
    throw new BadRequestException(
      `Cổng thuế liên tục báo lỗi, không lấy được dữ liệu. Chi tiết: ${list.failedSegments[0]}`,
    );
  }

  await deps.branches.preload();
  let imported = 0;
  let skipped = 0;
  const errors: string[] = [];
  const identityConflicts: IdentityConflict[] = [];
  const pendingIds: string[] = [];
  const total = list.rawItems.length;

  run.line({
    stage: 'list',
    level: 'success',
    total,
    current: 0,
    message: `Cổng trả ${total} hóa đơn (${list.pagesFetched} trang).`,
  });

  for (const [idx, raw] of list.rawItems.entries()) {
    const currentItem = formatInvoiceProgressRef({
      invoiceNo: String(raw.shdon ?? ''),
      serialNo: raw.khhdon ?? null,
      partnerName: direction === 'IN' ? raw.nbten : raw.nmten,
    });
    const pos = `(${idx + 1}/${total})`;
    try {
      const saved = await deps.store.upsertListItem(raw, direction);
      if (saved.conflict) identityConflicts.push(saved.conflict);
      if (saved.needsDetail) pendingIds.push(saved.id);
      if (saved.created) imported++;
      else skipped++;
      run.line({
        stage: 'store',
        current: idx + 1,
        currentItem,
        invoiceId: saved.id,
        level: saved.conflict ? 'warn' : saved.created ? 'success' : 'info',
        message: saved.conflict
          ? `${pos} Trùng định danh với hóa đơn khác, đã giữ bản hiện có.`
          : saved.created
            ? `${pos} Thêm mới${saved.needsDetail ? ', chờ tải chi tiết' : ''}.`
            : `${pos} Đã có, cập nhật thông tin từ Cổng${saved.needsDetail ? ', còn thiếu chi tiết' : ''}.`,
      });
    } catch (err) {
      errors.push((err as Error).message);
      run.line({
        stage: 'store',
        level: 'error',
        current: idx + 1,
        currentItem,
        message: `${pos} Lưu lỗi: ${(err as Error).message}`,
      });
    }
  }

  run.line({
    stage: 'store',
    level: errors.length > 0 ? 'warn' : 'success',
    current: total,
    message: `Đã lưu ${total} hóa đơn: thêm ${imported}, có sẵn ${skipped}, lỗi ${errors.length}. ${pendingIds.length} hóa đơn cần tải chi tiết.`,
  });
  deps.logger.log(
    `Đồng bộ ${direction} ${input.dateFrom}..${input.dateTo}: lấy ${total}, thêm ${imported}, có sẵn ${skipped}, lỗi ${errors.length}`,
  );
  if (errors.length > 0)
    deps.logger.error(
      `Lỗi lưu (${errors.length}): ${errors.slice(0, 5).join(', ')}`,
    );

  const result: SyncRangeResult = {
    totalItemsFetched: total,
    totalFromPortal: list.totalFromPortal,
    pagesFetched: list.pagesFetched,
    imported,
    skipped,
    direction,
    errors,
    failedSegments: list.failedSegments,
    truncatedWindows: list.truncatedWindows,
    identityConflicts,
    xmlDownloadQueued: pendingIds.length,
  };
  return { result, pendingIds, session: list.session };
}
