import {
  FINANCIAL_GROUP_CATEGORIES,
  isFinancialCategory,
  applyOpexListFilters,
  buildOpexColumnOptionsQuery,
} from './garage-opex-query.builder';

describe('garage-opex-query.builder', () => {
  describe('isFinancialCategory', () => {
    it('returns true for predefined financial keys', () => {
      expect(isFinancialCategory('LAI_VAY')).toBe(true);
      expect(isFinancialCategory('CHI_PHI_TAI_CHINH')).toBe(true);
      expect(isFinancialCategory('CHI_PHI_TAI_CHINH_KHAC')).toBe(true);
      expect(isFinancialCategory('PHI_TAI_CHINH')).toBe(true);
    });

    it('returns true for keys containing TAI_CHINH or LAI_VAY', () => {
      expect(isFinancialCategory('TAI_CHINH_NGAN_HANG')).toBe(true);
      expect(isFinancialCategory('CHI_PHI_LAI_VAY_THANG')).toBe(true);
    });

    it('returns false for non-financial keys', () => {
      expect(isFinancialCategory('NHAN_SU')).toBe(false);
      expect(isFinancialCategory('THUE_MAT_BANG')).toBe(false);
      expect(isFinancialCategory('HOA_HONG_TRUC_TIEP')).toBe(false);
      expect(isFinancialCategory('HHBH')).toBe(false);
      expect(isFinancialCategory(null)).toBe(false);
      expect(isFinancialCategory(undefined)).toBe(false);
    });
  });

  describe('applyOpexListFilters for cost_group', () => {
    let mockQb: any;

    beforeEach(() => {
      mockQb = {
        andWhere: jest.fn().mockReturnThis(),
      };
    });

    it('filters by FINANCIAL group correctly', () => {
      applyOpexListFilters(mockQb, { cost_group: 'FINANCIAL' });
      expect(mockQb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('opex.category_key IN (:...fin)'),
        expect.objectContaining({
          fin: FINANCIAL_GROUP_CATEGORIES,
        }),
      );
    });

    it('excludes FINANCIAL from OPEX group', () => {
      applyOpexListFilters(mockQb, { cost_group: 'OPEX' });
      expect(mockQb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('opex.category_key NOT IN (:...cogsCommFin)'),
        expect.objectContaining({
          finPattern: '%TAI_CHINH%',
        }),
      );
    });

    it('supports formatted number search in amount column options and column_search', () => {
      const optQb: any = {
        select: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
      };
      buildOpexColumnOptionsQuery(optQb, 'amount', '1.500.000 đ');
      const optBracket = optQb.andWhere.mock.calls.find(
        ([sql]: [unknown]) => typeof (sql as any)?.whereFactory === 'function',
      )?.[0];
      expect(optBracket).toBeDefined();
      const optSqb: any = { where: jest.fn(), orWhere: jest.fn() };
      optBracket.whereFactory(optSqb);
      expect(optSqb.where).toHaveBeenCalledWith(
        expect.stringContaining('opex.amount = :search_num_0'),
        { search_num_0: 1500000, search_like_0: '%1500000%' },
      );

      applyOpexListFilters(mockQb, {
        column_search: JSON.stringify({ amount: '250,5' }),
      } as any);
      const listBracket = mockQb.andWhere.mock.calls.find(
        ([sql]: [unknown]) => typeof (sql as any)?.whereFactory === 'function',
      )?.[0];
      const listSqb: any = { where: jest.fn(), orWhere: jest.fn() };
      listBracket.whereFactory(listSqb);
      expect(listSqb.where).toHaveBeenCalledWith(
        expect.stringContaining('opex.amount = :cSearch_amount_num_0'),
        { cSearch_amount_num_0: 250.5, cSearch_amount_like_0: '%250.5%' },
      );
    });
  });
});
