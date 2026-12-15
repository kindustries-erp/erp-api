import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { GarageOpexService } from '@/kgara-api-core/services/garage-opex.service';
import type {
  PeriodMonthRef,
  PeriodOpexGroup,
  PeriodOpexSummary,
} from '../dto/period-report.types';

type OpexSummaryV1 = Awaited<
  ReturnType<GarageOpexService['getSummaryByPeriod']>
>;

const toGroup = (group?: {
  total?: number;
  items?: Array<{
    categoryKey: string;
    categoryName: string;
    amount: number;
    note?: string | null;
  }>;
}): PeriodOpexGroup => ({
  total: Number(group?.total) || 0,
  items: (group?.items ?? []).map((i) => {
    const note = typeof i.note === 'string' ? i.note.trim() : '';
    const item = {
      categoryKey: String(i.categoryKey ?? ''),
      categoryName: String(i.categoryName ?? ''),
      amount: Number(i.amount) || 0,
    };
    return note ? { ...item, note } : item;
  }),
});

/** Đổi kết quả V1 sang dạng V2. */
export function fromOpexSummary(s: OpexSummaryV1): PeriodOpexSummary {
  return {
    directCost: toGroup(s.directCost),
    selling: toGroup(s.selling),
    opex: toGroup(s.opex),
    financial: toGroup(s.financialExpense),
    commission: toGroup(s.commission),
  };
}

/**
 * Cổng tạm sang chi phí nhập tay theo tháng của V1 (`GarageOpexService.getSummaryByPeriod`, bảng
 * `kgara_operating_expenses`): chi phí trực tiếp, bán hàng, vận hành, tài chính, hoa hồng. Chỉ đọc. Tra
 * service lúc chạy để không tạo vòng module; gỡ khi V2 có sổ chi phí riêng.
 */
@Injectable()
export class LegacyOpexSummary {
  constructor(private readonly moduleRef: ModuleRef) {}

  async forMonth(ref: PeriodMonthRef): Promise<PeriodOpexSummary> {
    const service = this.moduleRef.get(GarageOpexService, { strict: false });
    return fromOpexSummary(
      await service.getSummaryByPeriod(ref.year, ref.month),
    );
  }
}
