import {
  OpexCostGroup,
  OpexSource,
} from '../entities/operating-expense-garage.enums';

export const COST_GROUP_LABELS: Record<OpexCostGroup, string> = {
  [OpexCostGroup.OPEX]: 'Chi phí vận hành',
  [OpexCostGroup.COGS]: 'Giá vốn',
  [OpexCostGroup.COMMISSION]: 'Hoa hồng',
  [OpexCostGroup.FINANCIAL]: 'Chi phí tài chính',
};

export const SOURCE_LABELS: Record<OpexSource, string> = {
  [OpexSource.KGARA_V1]: 'Đồng bộ V1',
  [OpexSource.NATIVE]: 'Nhập V2',
};
