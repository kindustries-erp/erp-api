import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { OperatingExpenseGarage } from '../../operating-expenses-garage/entities/operating-expense-garage.entity';
import { garageDepreciation } from '../../operating-expenses-garage/helpers/garage-depreciation';
import {
  DEPRECIATION_KEY,
  isAutoDepreciation,
} from '../../operating-expenses-garage/rules/opex-write.rules';
import { isFinancialCategoryKey } from '../../operating-expenses-garage/rules/cost-group.rules';
import type {
  PeriodMonthRef,
  PeriodOpexGroup,
  PeriodOpexSummary,
} from '../dto/period-report.types';

/** Giá vốn trực tiếp trên P&L. */
const DIRECT_COST_KEYS: readonly string[] = [
  'HOA_HONG_TRUC_TIEP',
  'CHI_PHI_TRUC_TIEP_KHAC',
  'VAT_TU_TIEU_HAO',
  'CHI_NGOAI_PHIEU_DV',
];
/** HHBH hiển thị ở chi phí bán hàng. */
const SELLING_KEYS: readonly string[] = ['HHBH'];
/** Hai khoản này tính động từ P&L nên bỏ dòng nhập trong sổ chi phí. */
const COMPUTED_KEYS: readonly string[] = ['HOA_HONG_SALE', 'HOA_HONG_DV'];

function groupOf(categoryKey: string): keyof PeriodOpexSummary {
  if (DIRECT_COST_KEYS.includes(categoryKey)) return 'directCost';
  if (SELLING_KEYS.includes(categoryKey)) return 'selling';
  if (isFinancialCategoryKey(categoryKey)) return 'financial';
  return categoryKey.startsWith('HOA_HONG_') ? 'commission' : 'opex';
}

type OpexRow = Pick<
  OperatingExpenseGarage,
  'categoryKey' | 'categoryName' | 'amount' | 'note'
>;

export function summarizeOpexRows(rows: readonly OpexRow[]): PeriodOpexSummary {
  const empty = (): PeriodOpexGroup => ({ total: 0, items: [] });
  const out: PeriodOpexSummary = {
    directCost: empty(),
    selling: empty(),
    opex: empty(),
    financial: empty(),
    commission: empty(),
  };
  for (const row of rows) {
    if (COMPUTED_KEYS.includes(row.categoryKey)) continue;
    const group = out[groupOf(row.categoryKey)];
    const amount = Number(row.amount) || 0;
    const note = row.note?.trim();
    const item = {
      categoryKey: row.categoryKey,
      categoryName: row.categoryName,
      amount,
    };
    group.items.push(note ? { ...item, note } : item);
    group.total += amount;
  }
  return out;
}

/** Chi phí theo tháng của sổ chi phí V2 (`operating_expenses_garage`), chỉ đọc. */
@Injectable()
export class PeriodOpexSummaryService {
  constructor(private readonly dataSource: DataSource) {}

  async forMonth(ref: PeriodMonthRef): Promise<PeriodOpexSummary> {
    const rows = await this.dataSource
      .getRepository(OperatingExpenseGarage)
      .find({
        where: {
          periodYear: ref.year,
          periodMonth: ref.month,
          isDeleted: false,
        },
        order: { createdAt: 'ASC' },
      });
    if (!isAutoDepreciation(DEPRECIATION_KEY, ref.year)) {
      return summarizeOpexRows(rows);
    }
    // Từ 01/2027 khấu hao lấy số đã chốt ở sổ tài sản, bỏ mọi dòng nhập tay để không trừ hai lần.
    const month = `${ref.year}-${String(ref.month).padStart(2, '0')}`;
    const [auto] = await garageDepreciation(
      this.dataSource.manager,
      month,
      month,
    );
    return summarizeOpexRows([
      ...rows.filter((r) => r.categoryKey !== DEPRECIATION_KEY),
      ...(auto
        ? [
            {
              categoryKey: DEPRECIATION_KEY,
              categoryName: 'Khấu hao và phân bổ CCDC',
              amount: String(auto.amount),
              note: 'Từ sổ tài sản',
            },
          ]
        : []),
    ]);
  }
}
