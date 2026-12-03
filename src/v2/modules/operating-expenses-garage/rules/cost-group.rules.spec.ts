import { OpexCostGroup } from '../entities/operating-expense-garage.enums';
import {
  AUTO_COMMISSION_CATEGORY_KEYS,
  categoryKeysOfGroup,
  COGS_CATEGORY_KEYS,
  COMMISSION_CATEGORY_KEYS,
  FINANCIAL_CATEGORY_KEYS,
  isFinancialCategoryKey,
  OPEX_CATEGORY_KEYS,
  resolveCostGroup,
} from './cost-group.rules';

describe('cost-group.rules', () => {
  it.each([
    ...OPEX_CATEGORY_KEYS.map((k) => [k, OpexCostGroup.OPEX] as const),
    ...COGS_CATEGORY_KEYS.map((k) => [k, OpexCostGroup.COGS] as const),
    ...COMMISSION_CATEGORY_KEYS.map(
      (k) => [k, OpexCostGroup.COMMISSION] as const,
    ),
    ...FINANCIAL_CATEGORY_KEYS.map(
      (k) => [k, OpexCostGroup.FINANCIAL] as const,
    ),
  ])('resolveCostGroup(%s) = %s', (key, group) => {
    expect(resolveCostGroup(key)).toBe(group);
  });

  it('nhóm tài chính khớp cả chuỗi con TAI_CHINH và LAI_VAY', () => {
    expect(resolveCostGroup('PHI_TAI_CHINH_NGAN_HANG')).toBe(
      OpexCostGroup.FINANCIAL,
    );
    expect(resolveCostGroup('LAI_VAY_NGAN_HAN')).toBe(OpexCostGroup.FINANCIAL);
    expect(isFinancialCategoryKey('KHAC')).toBe(false);
    expect(isFinancialCategoryKey(null)).toBe(false);
  });

  it('key lạ, rỗng hoặc null rơi về OPEX', () => {
    expect(resolveCostGroup('MOT_KEY_LA')).toBe(OpexCostGroup.OPEX);
    expect(resolveCostGroup('')).toBe(OpexCostGroup.OPEX);
    expect(resolveCostGroup(undefined)).toBe(OpexCostGroup.OPEX);
    expect(resolveCostGroup('  HHBH  ')).toBe(OpexCostGroup.COMMISSION);
  });

  it('hoa hồng tự tính nằm trong nhóm COMMISSION', () => {
    for (const k of AUTO_COMMISSION_CATEGORY_KEYS) {
      expect(resolveCostGroup(k)).toBe(OpexCostGroup.COMMISSION);
    }
  });

  it('categoryKeysOfGroup trả đúng danh sách', () => {
    expect(categoryKeysOfGroup(OpexCostGroup.COGS)).toBe(COGS_CATEGORY_KEYS);
    expect(categoryKeysOfGroup(OpexCostGroup.OPEX)).toBe(OPEX_CATEGORY_KEYS);
    expect(categoryKeysOfGroup(OpexCostGroup.FINANCIAL)).toBe(
      FINANCIAL_CATEGORY_KEYS,
    );
    expect(categoryKeysOfGroup(OpexCostGroup.COMMISSION)).toBe(
      COMMISSION_CATEGORY_KEYS,
    );
  });
});
