import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { DebtGroupQueryService } from './debt-group-query.service';

export type { DebtGroupListQuery as CustomerDebtListQuery } from './debt-group-query.service';

/** Phải thu (khách và bảo hiểm) từ sổ nợ, gộp theo `groupBy` (mặc định theo xe). */
@Injectable()
export class CustomerDebtQueryService extends DebtGroupQueryService {
  protected readonly direction = 'RECEIVABLE' as const;

  constructor(@InjectDataSource() dataSource: DataSource) {
    super(dataSource);
  }
}
