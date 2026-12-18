import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';

import {
  EinvoiceGdtSyncService,
  EinvoiceSyncProgressEvent,
  GdtSessionService,
} from '@/v2/modules/einvoice-sync-finance';

import { PortalFetchDto } from '../dto/portal-invoice.dto';
import { ErpInvoice } from '../entities/erp_invoice.entity';
import { InvoiceLifecycleService } from './invoice-lifecycle.service';

export type PortalProgressEvent = EinvoiceSyncProgressEvent;

/**
 * Route portal của V1 (cấu hình, đăng nhập, đồng bộ). Phần đồng bộ GDT đã chuyển sang V2
 * (`einvoice-sync-finance`): V2 ghi `finance_invoices` rồi mirror về `erp_invoices` cùng id,
 * nên route, DTO và dạng response giữ nguyên, erp-web không phải đổi.
 */
@Injectable()
export class InvoicePortalService {
  constructor(
    private readonly sessions: GdtSessionService,
    private readonly sync: EinvoiceGdtSyncService,
    private readonly lifecycleService: InvoiceLifecycleService,
  ) {}

  /** SSE `portal/progress`: tiến trình của lượt đồng bộ V2 (cron và thao tác tay). */
  get progress$(): Subject<PortalProgressEvent> {
    return this.sync.progress$;
  }

  /** Trạng thái cấu hình cho UI, không trả token/cookies thô. */
  getPortalConfig() {
    return this.sessions.getPublicConfig();
  }

  getInternalPortalConfig() {
    return this.sessions.getCredentials();
  }

  savePortalConfig(
    token: string,
    cookies?: string,
    username?: string,
    password?: string,
  ) {
    return this.sessions.saveCredentials(token, cookies, username, password);
  }

  autoReloginWithRetry(maxRetries?: number, retryDelayMs?: number) {
    return this.sessions.autoRelogin(maxRetries, retryDelayMs);
  }

  getCaptcha() {
    return this.sessions.getCaptcha();
  }

  loginWithCaptcha(dto: {
    username: string;
    password?: string;
    cvalue: string;
    ckey: string;
  }) {
    return this.sessions.loginWithCaptcha(dto);
  }

  checkTokenValid(token: string, cookies?: string): Promise<boolean> {
    if (!token) return Promise.resolve(false);
    return this.sessions.isTokenValid(token, cookies);
  }

  syncFromPortal(
    dto: PortalFetchDto,
    userId?: string,
    waitForCompletion = false,
  ) {
    return this.sync.syncRange({
      direction: (dto.type ?? 'purchase') === 'purchase' ? 'IN' : 'OUT',
      dateFrom: dto.dateFrom,
      dateTo: dto.dateTo,
      token: dto.token,
      cookies: dto.cookies,
      actorId: userId,
      waitForCompletion,
      runId: dto.runId,
    });
  }

  bulkDownloadXml(
    token: string | undefined,
    cookies: string | undefined,
    direction: 'IN' | 'OUT',
    runId?: string,
  ) {
    return this.sync.bulkDownloadXml(token, cookies, direction, runId);
  }

  /** Đồng bộ chi tiết qua V2, trả bản V1 đã được mirror (cùng id). */
  async syncDetailFromPortal(
    id: string,
    token?: string,
    cookies?: string,
  ): Promise<ErpInvoice> {
    await this.sync.syncDetail(id, token, cookies);
    return (await this.lifecycleService.findOne(id)).data as ErpInvoice;
  }
}
