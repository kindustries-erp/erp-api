import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { AbstractNetoffFlowService } from '@/v2/core/flows/netoff';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';

import { CashflowNetoffSourceAdapter } from '../adapters/cashflow-netoff-source.adapter';
import { InvoiceNetoffTargetAdapter } from '../adapters/invoice-netoff-target.adapter';
import { NetoffLedgerAdapter } from '../adapters/netoff-ledger.adapter';
import { NetoffAfterCommitService } from './netoff-after-commit.service';

/**
 * Orchestrator cấn trừ dòng tiền V2 ↔ chứng từ, ghi sổ `finance_netoff_allocations`.
 * Thêm loại đích (phiếu garage, công nợ): viết adapter rồi khai thêm trong `targets`.
 */
@Injectable()
export class NetoffFlowCommandService extends AbstractNetoffFlowService {
  protected readonly targets: InvoiceNetoffTargetAdapter[];

  constructor(
    protected readonly dataSource: DataSource,
    protected readonly events: NetoffAfterCommitService,
    protected readonly idempotency: FlowIdempotencyStore,
    protected readonly source: CashflowNetoffSourceAdapter,
    invoices: InvoiceNetoffTargetAdapter,
    protected readonly ledger: NetoffLedgerAdapter,
  ) {
    super();
    this.targets = [invoices];
  }
}
