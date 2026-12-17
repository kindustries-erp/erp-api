import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { DebtGroupQueryService } from './debt-group-query.service';

export type { DebtGroupListQuery as SupplierDebtListQuery } from './debt-group-query.service';

/**
 * Phải trả (NCC, hoa hồng) từ sổ nợ, gộp theo `groupBy` (mặc định theo xe). Đã trả tính theo
 * `LEDGER_COUNTED_PAID_SQL` (khớp V1). Tên khách lấy từ `cases_garage`, không đọc `kgara_cases`.
 */
@Injectable()
export class SupplierDebtQueryService extends DebtGroupQueryService {
  protected readonly direction = 'PAYABLE' as const;

  constructor(@InjectDataSource() dataSource: DataSource) {
    super(dataSource);
  }
}
