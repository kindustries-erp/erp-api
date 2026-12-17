import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';

import type { CaseDebtsRefresherPort } from '../../cases-garage/ports/case-debts-refresher.port';
import { GarageAllocationSyncService } from './garage-allocation-sync.service';

/** Vụ việc đổi cấu hình hoặc hóa đơn liên kết: dựng lại nợ gốc và phân bổ trong một transaction riêng. */
@Injectable()
export class GarageCaseDebtsRefresherService implements CaseDebtsRefresherPort {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly sync: GarageAllocationSyncService,
  ) {}

  async refreshCaseDebts(caseId: string): Promise<void> {
    await this.dataSource.transaction((manager) =>
      this.sync.syncCase(manager, caseId),
    );
  }
}
