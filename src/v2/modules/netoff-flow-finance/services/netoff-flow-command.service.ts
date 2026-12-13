import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { AbstractNetoffFlowService } from '@/v2/core/netoff-flow-core';

import { CashflowNetoffSourceAdapter } from '../adapters/cashflow-netoff-source.adapter';
import { InvoiceNetoffTargetAdapter } from '../adapters/invoice-netoff-target.adapter';
import { NetoffLedgerAdapter } from '../adapters/netoff-ledger.adapter';
import { LegacyNetoffBridgeAdapter } from '../legacy/legacy-netoff-bridge.adapter';
import { NetoffAfterCommitService } from './netoff-after-commit.service';

/**
 * Orchestrator cấn trừ dòng tiền V2 ↔ chứng từ, ghi sổ `finance_netoff_allocations` và soi V1.
 * Thêm loại đích (phiếu garage, công nợ): viết adapter rồi khai thêm trong `targets`.
 */
@Injectable()
export class NetoffFlowCommandService extends AbstractNetoffFlowService {
  protected readonly targets: InvoiceNetoffTargetAdapter[];

  constructor(
    protected readonly dataSource: DataSource,
    protected readonly events: NetoffAfterCommitService,
    protected readonly source: CashflowNetoffSourceAdapter,
    invoices: InvoiceNetoffTargetAdapter,
    protected readonly ledger: NetoffLedgerAdapter,
    protected readonly bridge: LegacyNetoffBridgeAdapter,
  ) {
    super();
    this.targets = [invoices];
  }
}
