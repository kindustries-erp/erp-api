import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { OperatingExpenseGarage } from '../../operating-expenses-garage/entities/operating-expense-garage.entity';
import { garageDepreciation } from '../../operating-expenses-garage/helpers/garage-depreciation';
import {
  garagePayroll,
  STAFF_COST_KEY,
} from '../../operating-expenses-garage/helpers/garage-payroll';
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
    const rows: OpexRow[] = await this.dataSource
      .getRepository(OperatingExpenseGarage)
      .find({
        where: {
          periodYear: ref.year,
          periodMonth: ref.month,
          isDeleted: false,
        },
        order: { createdAt: 'ASC' },
      });
    const month = `${ref.year}-${String(ref.month).padStart(2, '0')}`;
    return summarizeOpexRows(await this.withAutoCosts(rows, ref.year, month));
  }

  /**
   * Thay dòng nhập tay bằng số đã chốt để không trừ hai lần: khấu hao từ sổ tài sản (01/2027), nhân sự từ bảng lương
   * (02/2027, chỉ tháng Garage đã chốt lương; chưa chốt thì giữ số nhập tay).
   */
  private async withAutoCosts(
    rows: OpexRow[],
    year: number,
    month: string,
  ): Promise<OpexRow[]> {
    if (!isAutoDepreciation(DEPRECIATION_KEY, year)) return rows;
    const m = this.dataSource.manager;
    const [depreciation] = await garageDepreciation(m, month, month);
    const [payroll] = await garagePayroll(m, month, month);
    const out = rows.filter(
      (r) =>
        r.categoryKey !== DEPRECIATION_KEY &&
        !(payroll && r.categoryKey === STAFF_COST_KEY),
    );
    if (payroll) {
      out.push({
        categoryKey: STAFF_COST_KEY,
        categoryName: 'Nhân sự',
        amount: String(payroll.amount),
        note: 'Từ bảng lương, chưa gồm hoa hồng',
      });
    }
    if (depreciation) {
      out.push({
        categoryKey: DEPRECIATION_KEY,
        categoryName: 'Khấu hao và phân bổ CCDC',
        amount: String(depreciation.amount),
        note: 'Từ sổ tài sản',
      });
    }
    return out;
  }
}
