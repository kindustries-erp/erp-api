import { Brackets } from 'typeorm';
import {
  getCaseColumnSelectExpr,
  getCaseServiceColumnSelectExpr,
  applySingleCaseColumnFilter,
  applyCaseOptionFilters,
  applyCaseListFilters,
  applySingleCaseServiceColumnFilter,
  applyCaseServiceFilters,
  quotationStatusSql,
} from './kgara-case-filter.helper';

describe('kgara-case-filter.helper', () => {
  describe('quotationStatusSql', () => {
    it('dùng alias được truyền và giữ đúng điều kiện Báo giá', () => {
      expect(quotationStatusSql('c')).toBe(
        `("c"."tinh_trang_dich_vu" = 1 OR "c"."ten_tinh_trang_dich_vu" ILIKE '%báo giá%' OR "c"."ten_tinh_trang_dich_vu" ILIKE '%nháp%' OR "c"."ten_tinh_trang_dich_vu" ILIKE '%chờ%')`,
      );
    });
  });

  describe('getCaseColumnSelectExpr', () => {
    it('should map standard case columns to SQL expressions with so_chung_tu as single source of truth', () => {
      // Fix triệt để: caseCode trỏ trực tiếp về "case"."so_chung_tu", không ghép chuỗi lỏng lẻo
      expect(getCaseColumnSelectExpr('caseCode')).toBe('"case"."so_chung_tu"');
      expect(getCaseColumnSelectExpr('soChungTu')).toBe('"case"."so_chung_tu"');
      expect(getCaseColumnSelectExpr('licensePlate')).toBe(
        '"case"."bien_so_xe"',
      );
      expect(getCaseColumnSelectExpr('totalAmount')).toBe(
        '"case"."tien_co_thue"',
      );
      expect(getCaseColumnSelectExpr('doanhThu')).toBe(
        'COALESCE("case"."doanh_thu", "gp"."doanh_thu")',
      );
      // Chi phí ghi nhận cộng HH chung (quy tắc hoa hồng).
      expect(getCaseColumnSelectExpr('chiPhi')).toContain(
        'COALESCE("case"."chi_phi", "gp"."chi_phi")',
      );
      expect(getCaseColumnSelectExpr('chiPhi')).toContain('TienFeedback');
      expect(getCaseColumnSelectExpr('loiNhuan')).toContain('TienFeedback');
      expect(getCaseColumnSelectExpr('doanhThu')).not.toContain('tien_co_thue');
      expect(getCaseColumnSelectExpr('loiNhuan')).not.toContain('tien_co_thue');
      expect(getCaseColumnSelectExpr('margin')).not.toContain('tien_co_thue');
      expect(getCaseColumnSelectExpr('invalidColumn')).toBeNull();
    });
  });

  describe('getCaseColumnSelectExpr - cột xe và đối tượng thanh toán', () => {
    it.each([
      ['soKhung', '"case"."so_khung"'],
      ['hangXe', '"case"."hang_xe_name"'],
      ['hangXeCode', '"case"."hang_xe_code"'],
      ['dongXe', '"case"."dong_xe_name"'],
      ['dongXeCode', '"case"."dong_xe_code"'],
      ['namSanXuat', '"case"."nam_san_xuat"'],
      ['doiTuongThanhToan', '"case"."doi_tuong_thanh_toan_name"'],
      ['doiTuongThanhToanCode', '"case"."doi_tuong_thanh_toan_code"'],
      ['tenKhachHang', '"case"."ten_khach_hang"'],
    ])('map %s', (key, expr) => {
      expect(getCaseColumnSelectExpr(key)).toBe(expr);
    });
  });

  describe('getCaseServiceColumnSelectExpr', () => {
    it('should map service columns to SQL expressions', () => {
      expect(getCaseServiceColumnSelectExpr('sanPhamCode')).toBe(
        '"srv"."san_pham_code"',
      );
      expect(getCaseServiceColumnSelectExpr('donGia')).toBe('"srv"."don_gia"');
      expect(getCaseServiceColumnSelectExpr('tienCoThue')).toBe(
        '"srv"."tien_co_thue"',
      );
      expect(getCaseServiceColumnSelectExpr('nonExistent')).toBeNull();
    });
  });

  describe('applySingleCaseColumnFilter', () => {
    it('should handle date range filters', () => {
      const qb: any = { andWhere: jest.fn() };
      applySingleCaseColumnFilter(
        qb,
        'caseDate',
        ['2026-01-01..2026-01-31'],
        'test',
      );
      expect(qb.andWhere).toHaveBeenCalledTimes(2);
    });

    it('should handle collectionProgress filter', () => {
      const qb: any = { andWhere: jest.fn() };
      applySingleCaseColumnFilter(
        qb,
        'collectionProgress',
        ['PAID', 'UNPAID'],
        'test',
      );
      expect(qb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('tienConPhaiThanhToan'),
      );
    });

    it('should handle vatInvoice filter', () => {
      const qb: any = { andWhere: jest.fn() };
      applySingleCaseColumnFilter(qb, 'vatInvoice', ['YES'], 'test');
      expect(qb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('DaTaoHoaDonThue'),
      );
    });

    it('should handle caseCode with __ALL_MATCHING__ across both so_chung_tu and bien_so_xe', () => {
      const qb: any = { andWhere: jest.fn().mockReturnThis() };
      applySingleCaseColumnFilter(
        qb,
        'caseCode',
        ['__ALL_MATCHING__', 'PDV-001;51F-123.45'],
        'test_case_code',
      );
      expect(qb.andWhere).toHaveBeenCalled();
      const bracketArg = qb.andWhere.mock.calls[0][0];
      expect(bracketArg).toBeInstanceOf(Brackets);
    });

    it('should handle caseCode with exact quote search', () => {
      const qb: any = { andWhere: jest.fn().mockReturnThis() };
      applySingleCaseColumnFilter(
        qb,
        'caseCode',
        ['"PDV-202607-001"'],
        'test_exact',
      );
      expect(qb.andWhere).toHaveBeenCalled();
      const bracketArg = qb.andWhere.mock.calls[0][0];
      expect(bracketArg).toBeInstanceOf(Brackets);

      // Verify inner query builder call inside bracket
      const sqb: any = { where: jest.fn(), orWhere: jest.fn() };
      bracketArg.whereFactory(sqb);
      expect(sqb.where).toHaveBeenCalledWith(
        expect.stringContaining(
          '"case"."so_chung_tu" ILIKE :test_exact_exact_0',
        ),
        { test_exact_exact_0: 'PDV-202607-001' },
      );
    });

    it('should handle caseCode with semicolon multi-keyword', () => {
      const qb: any = { andWhere: jest.fn().mockReturnThis() };
      applySingleCaseColumnFilter(
        qb,
        'caseCode',
        ['PDV-001;PDV-002'],
        'test_multi',
      );
      expect(qb.andWhere).toHaveBeenCalled();
      const bracketArg = qb.andWhere.mock.calls[0][0];
      expect(bracketArg).toBeInstanceOf(Brackets);
    });

    it('should handle caseCode with plain license plate and composite value', () => {
      const qb: any = { andWhere: jest.fn().mockReturnThis() };
      applySingleCaseColumnFilter(
        qb,
        'caseCode',
        ['51F-123.45', 'PDV-001:::51G-999.99'],
        'test_plate_in',
      );
      expect(qb.andWhere).toHaveBeenCalled();
      const bracketArg = qb.andWhere.mock.calls[0][0];
      expect(bracketArg).toBeInstanceOf(Brackets);

      const sqb: any = { where: jest.fn(), orWhere: jest.fn() };
      bracketArg.whereFactory(sqb);
      expect(sqb.where).toHaveBeenCalledWith(
        expect.stringContaining(
          '"case"."so_chung_tu" IN (:...test_plate_in_in_vals)',
        ),
        {
          test_plate_in_in_vals: ['51F-123.45', 'PDV-001', '51G-999.99'],
          // giá trị đã chuẩn hóa để so với biển số chuẩn hóa (không phân biệt dấu câu, hoa/thường)
          test_plate_in_in_vals_plate: ['51F12345', 'PDV001', '51G99999'],
        },
      );
      const cond = sqb.where.mock.calls[0][0] as string;
      expect(cond).toContain('IN (:...test_plate_in_in_vals_plate)');
      expect(cond).toContain('TRANSLATE("case"."bien_so_xe",');
    });

    it('bỏ vế so khớp biển chuẩn hóa khi giá trị không còn ký tự hợp lệ', () => {
      const qb: any = { andWhere: jest.fn().mockReturnThis() };
      applySingleCaseColumnFilter(qb, 'caseCode', ['---'], 'test_junk');
      const sqb: any = { where: jest.fn(), orWhere: jest.fn() };
      qb.andWhere.mock.calls[0][0].whereFactory(sqb);

      const [cond, params] = sqb.where.mock.calls[0];
      expect(cond).not.toContain('_plate');
      expect(params).toEqual({ test_junk_in_vals: ['---'] });
    });

    it('should handle caseCode with __BLANK__', () => {
      const qb: any = { andWhere: jest.fn().mockReturnThis() };
      applySingleCaseColumnFilter(qb, 'caseCode', ['__BLANK__'], 'test_blank');
      expect(qb.andWhere).toHaveBeenCalledWith(
        '("case"."so_chung_tu" IS NULL OR "case"."so_chung_tu" = \'\')',
      );
    });

    it('should handle customer with __ALL_MATCHING__ multi-field search', () => {
      const qb: any = { andWhere: jest.fn().mockReturnThis() };
      applySingleCaseColumnFilter(
        qb,
        'customer',
        ['__ALL_MATCHING__', 'Công ty ABC'],
        'test_customer',
      );
      expect(qb.andWhere).toHaveBeenCalled();
      const bracketArg = qb.andWhere.mock.calls[0][0];
      expect(bracketArg).toBeInstanceOf(Brackets);
    });

    it('should handle generic text column with exact and plain values', () => {
      const qb: any = { andWhere: jest.fn().mockReturnThis() };
      applySingleCaseColumnFilter(
        qb,
        'licensePlate',
        ['"51F-123.45"', '51G-999.99'],
        'test_plate',
      );
      expect(qb.andWhere).toHaveBeenCalled();
      const bracketArg = qb.andWhere.mock.calls[0][0];
      expect(bracketArg).toBeInstanceOf(Brackets);

      const sqb: any = { where: jest.fn(), orWhere: jest.fn() };
      bracketArg.whereFactory(sqb);
      expect(sqb.where).toHaveBeenCalledWith(
        expect.stringContaining('ILIKE :test_plate_txt_exact_0'),
        { test_plate_txt_exact_0: '51F-123.45' },
      );
      expect(sqb.orWhere).toHaveBeenCalledWith(
        expect.stringContaining('IN (:...test_plate_txt_in)'),
        { test_plate_txt_in: ['51G-999.99'] },
      );
    });
  });

  describe('applyCaseOptionFilters and applyCaseListFilters', () => {
    it('should safely parse JSON filters', () => {
      const qb: any = { andWhere: jest.fn() };
      const filters = JSON.stringify({ classification: ['SUA_CHUA_CHUNG'] });
      applyCaseListFilters(qb, filters);
      expect(qb.andWhere).toHaveBeenCalled();
    });

    it('should ignore invalid JSON gracefully', () => {
      const qb: any = { andWhere: jest.fn() };
      expect(() => applyCaseListFilters(qb, '{invalid-json')).not.toThrow();
      expect(qb.andWhere).not.toHaveBeenCalled();
    });
  });

  describe('applyCaseServiceFilters', () => {
    it('should apply service filters', () => {
      const qb: any = { andWhere: jest.fn() };
      const filters = JSON.stringify({ serviceType: ['PT'] });
      applyCaseServiceFilters(qb, filters);
      expect(qb.andWhere).toHaveBeenCalled();
    });

    it('should apply numeric __ALL_MATCHING__ search with formatted amounts on cases and services', () => {
      const qbCase: any = { andWhere: jest.fn() };
      applyCaseListFilters(
        qbCase,
        JSON.stringify({ doanhThu: ['__ALL_MATCHING__', '1.500.000 đ'] }),
      );
      const caseBracket = qbCase.andWhere.mock.calls[0][0];
      expect(caseBracket).toBeInstanceOf(Brackets);
      const caseSqb: any = { where: jest.fn(), orWhere: jest.fn() };
      caseBracket.whereFactory(caseSqb);
      expect(caseSqb.where).toHaveBeenCalledWith(
        expect.stringContaining('= :list_doanhThu_search_num_0'),
        expect.objectContaining({
          list_doanhThu_search_num_0: 1500000,
          list_doanhThu_search_like_0: '%1500000%',
        }),
      );

      const qbSrv: any = { andWhere: jest.fn() };
      applyCaseServiceFilters(
        qbSrv,
        JSON.stringify({ donGia: ['__ALL_MATCHING__', '250,5'] }),
      );
      const srvBracket = qbSrv.andWhere.mock.calls[0][0];
      expect(srvBracket).toBeInstanceOf(Brackets);
      const srvSqb: any = { where: jest.fn(), orWhere: jest.fn() };
      srvBracket.whereFactory(srvSqb);
      expect(srvSqb.where).toHaveBeenCalledWith(
        expect.stringContaining('= :list_donGia_search_num_0'),
        expect.objectContaining({
          list_donGia_search_num_0: 250.5,
          list_donGia_search_like_0: '%250.5%',
        }),
      );
    });
  });
});
