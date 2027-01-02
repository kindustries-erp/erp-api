import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { ErpAction } from '@/v2/core/platform/rbac';

import type {
  OpenFinanceWebSessionDto,
  SaveFinanceWebDraftDto,
} from './dto/reconciliation-finance-web.dto';
import { ReconciliationBatchFinance } from './entities/reconciliation-batch-finance.entity';
import type { FinanceWebDraftRow } from './helpers/reconciliation-finance-web.types';
import {
  NetoffAccessService,
  type NetoffCaller,
} from './services/netoff-access.service';
import { ReconciliationFinanceWebSessionService } from './services/reconciliation-finance-web-session.service';

/**
 * Facade phiên đối soát web: kiểm quyền theo nguồn và quyền trên hóa đơn trước khi gọi phiên. Luôn lấy mọi chi nhánh,
 * không theo chi nhánh đang chọn: chi nhánh trên chứng từ có thể gắn sai, lọc theo đó sẽ thiếu số liệu.
 */
@Injectable()
export class ReconciliationFinanceWebService {
  constructor(
    @InjectRepository(ReconciliationBatchFinance)
    private readonly batches: Repository<ReconciliationBatchFinance>,
    private readonly access: NetoffAccessService,
    private readonly sessions: ReconciliationFinanceWebSessionService,
  ) {}

  async open(caller: NetoffCaller, dto: OpenFinanceWebSessionDto) {
    await this.access.assertSource(caller, dto.sourceType, ErpAction.READ);
    if (dto.dateFrom > dto.dateTo) {
      throw new BadRequestException('Từ ngày phải trước đến ngày');
    }
    return this.sessions.open(
      {
        sourceType: dto.sourceType,
        dateFrom: dto.dateFrom,
        dateTo: dto.dateTo,
        branchId: null,
      },
      caller.userId || null,
    );
  }

  async list(caller: NetoffCaller) {
    const sources = await this.access.allowedSources(caller);
    return this.sessions.list(caller.userId || null, null, sources);
  }

  async get(caller: NetoffCaller, id: string) {
    await this.guard(caller, id, ErpAction.READ);
    return this.sessions.get(id, caller.userId || null);
  }

  async saveDraft(
    caller: NetoffCaller,
    id: string,
    dto: SaveFinanceWebDraftDto,
  ) {
    await this.guard(caller, id, ErpAction.UPDATE);
    if (dto.rows.some((row) => row.kind === 'INVOICE')) {
      await this.access.assertInvoiceUpdate(caller);
    }
    return this.sessions.saveDraft(
      id,
      { version: dto.version, rows: dto.rows as FinanceWebDraftRow[] },
      caller.userId || null,
    );
  }

  async refresh(caller: NetoffCaller, id: string, version: number) {
    await this.guard(caller, id, ErpAction.READ);
    return this.sessions.refresh(id, version, caller.userId || null);
  }

  async preview(caller: NetoffCaller, id: string, version: number) {
    await this.guard(caller, id, ErpAction.UPDATE);
    return this.sessions.preview(
      id,
      version,
      caller.userId || null,
      async (ids) =>
        new Set(
          (await this.access.visibleVouchers(caller, ids)).map((v) => v.id),
        ),
    );
  }

  /** Phiên cũ mở theo một chi nhánh thì thiếu số liệu, không dùng nữa. */
  private async guard(
    caller: NetoffCaller,
    id: string,
    action: ErpAction,
  ): Promise<void> {
    const session = await this.batches.findOne({
      where: { id, kind: 'EXPORT', channel: 'WEB' },
      select: { id: true, sourceType: true, branchId: true },
    });
    if (!session || session.branchId !== null) {
      throw new NotFoundException('Không tìm thấy phiên đối soát');
    }
    await this.access.assertSource(caller, session.sourceType, action);
  }
}
