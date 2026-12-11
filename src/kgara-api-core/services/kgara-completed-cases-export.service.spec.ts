import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { KgaraCompletedCasesExportService } from './kgara-completed-cases-export.service';
import { KgaraCase } from '../entities/kgara_case.entity';
import { KgaraCaseSettlement } from '../entities/kgara_case_settlement.entity';
import { KgaraCaseService } from '../entities/kgara_case_service.entity';
import { KgaraBranch } from '../entities/kgara_branch.entity';
import { KgaraGrossProfit } from '../entities/kgara_gross_profit.entity';
import { KgaraCaseLinkedInvoice } from '../entities/kgara_case_linked_invoice.entity';
import { GarageHubService } from '../hub/garage-hub.service';

describe('KgaraCompletedCasesExportService', () => {
  let service: KgaraCompletedCasesExportService;

  const mockCaseRepo = {
    createQueryBuilder: jest.fn().mockReturnValue({
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      leftJoinAndMapOne: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([
        {
          id: 'case-1',
          hdPhieuDichVuId: 'hd-1',
          soChungTu: 'PDV-001',
          bienSoXe: '51A-99999',
          khachHangCode: 'KH-1',
          khachHangName: 'Nguyễn Văn A',
          branchExternalId: 'CN-1',
          classification: 'SUA_CHUA_CHUNG',
          ngayTiepNhan: new Date('2026-03-01'),
          ngayHoanThanhCongViec: new Date('2026-03-05'),
          tienCoThue: 20000000,
          tienDaThanhToan: 15000000,
          tienConPhaiThanhToan: 5000000,
          doanhThu: 20000000,
          chiPhi: 12000000,
          loiNhuan: 8000000,
          tenTinhTrangDichVu: 'Hoàn tất',
        },
      ]),
    }),
  };

  const mockSettlementRepo = {
    manager: { query: jest.fn().mockResolvedValue([]) },
    createQueryBuilder: jest.fn().mockReturnValue({
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      addGroupBy: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue([
        {
          caseId: 'case-1',
          settlementType: 'RECEIPT',
          totalAmount: '15000000',
        },
        {
          caseId: 'case-1',
          settlementType: 'PAYMENT',
          totalAmount: '10000000',
        },
      ]),
    }),
  };

  const mockServiceRepo = {
    createQueryBuilder: jest.fn().mockReturnValue({
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([
        {
          id: 'srv-1',
          hdPhieuDichVuId: 'hd-1',
          sanPhamCode: 'LOC_GIO',
          sanPhamName: 'Lọc gió động cơ',
          noiDungChiTiet: 'Thay lọc gió',
          loaiSanPhamCode: 'PT',
          donViTinhText: 'Cái',
          soLuongHoaDon: 1,
          donGia: 5000000,
          tienChuaThue: 5000000,
          thueSuat: 0.1,
          tienCoThue: 5500000,
          tienPhuTung: 5500000,
          giaVonPhuTung: 3000000,
        },
        {
          id: 'srv-2',
          hdPhieuDichVuId: 'hd-1',
          sanPhamCode: 'CONG_THAY',
          sanPhamName: 'Công bảo dưỡng',
          noiDungChiTiet: 'Tiền công',
          loaiSanPhamCode: 'DV',
          donViTinhText: 'Giờ',
          soLuongHoaDon: 2,
          donGia: 7250000,
          tienChuaThue: 14500000,
          thueSuat: 0,
          tienCoThue: 14500000,
          tienDichVu: 14500000,
          giaVonPhuTung: 0,
        },
      ]),
    }),
  };

  const mockBranchRepo = {
    find: jest
      .fn()
      .mockResolvedValue([{ externalId: 'CN-1', name: 'Chi nhánh Quận 1' }]),
  };

  const mockGrossProfitRepo = {};
  const mockLinkedInvoiceRepo = {
    createQueryBuilder: jest.fn().mockReturnValue({
      leftJoin: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      getRawMany: jest
        .fn()
        .mockResolvedValue([{ caseDbId: 'case-1', invoiceNos: 'VAT-001' }]),
    }),
  };

  const mockHub = {
    getCaseLedger: jest.fn().mockResolvedValue({
      'case-1': { expectedIn: 300000, plannedOut: 150000 },
    }),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        KgaraCompletedCasesExportService,
        { provide: getRepositoryToken(KgaraCase), useValue: mockCaseRepo },
        {
          provide: getRepositoryToken(KgaraCaseSettlement),
          useValue: mockSettlementRepo,
        },
        {
          provide: getRepositoryToken(KgaraCaseService),
          useValue: mockServiceRepo,
        },
        { provide: getRepositoryToken(KgaraBranch), useValue: mockBranchRepo },
        {
          provide: getRepositoryToken(KgaraGrossProfit),
          useValue: mockGrossProfitRepo,
        },
        {
          provide: getRepositoryToken(KgaraCaseLinkedInvoice),
          useValue: mockLinkedInvoiceRepo,
        },
        { provide: GarageHubService, useValue: mockHub },
      ],
    }).compile();

    service = module.get<KgaraCompletedCasesExportService>(
      KgaraCompletedCasesExportService,
    );
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should export completed cases with 3 sheets and dynamic formulas', async () => {
    const buffer = await service.exportCompletedCasesExcel({
      date_from: '2026-03-01',
      date_to: '2026-03-31',
    });

    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(0);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);

    // 1. Kiểm tra Sheet 1: Bảng kê phiếu kết thúc
    const sheet1 = workbook.getWorksheet('Bảng kê phiếu kết thúc');
    expect(sheet1).toBeDefined();

    // Headers: cột W (23) là Thuế GTGT, đứng ngay trái Doanh thu (X)
    expect(sheet1?.getRow(4).getCell(11).value).toBe('Phải thu BH (VNĐ)');
    expect(sheet1?.getRow(4).getCell(12).value).toBe('Phải thu KH (VNĐ)');
    expect(sheet1?.getRow(4).getCell(13).value).toBe(
      'HH chung chưa phân bên (VNĐ)',
    );
    expect(sheet1?.getRow(4).getCell(14).value).toBe('Phải thu (VNĐ)');
    expect(sheet1?.getRow(4).getCell(15).value).toBe('Đã thu (VNĐ)');
    expect(sheet1?.getRow(4).getCell(16).value).toBe('Còn lại phải thu (VNĐ)');
    expect(sheet1?.getRow(4).getCell(17).value).toBe('Ghi chú thu');
    expect(sheet1?.getRow(4).getCell(18).value).toBe('Chi phí nhân công (VNĐ)');
    expect(sheet1?.getRow(4).getCell(19).value).toBe('Chi phí phụ tùng (VNĐ)');
    expect(
      [20, 21, 22].map((col) => sheet1?.getRow(4).getCell(col).value),
    ).toEqual([
      'HH môi giới (VNĐ)',
      'HH giám định viên (VNĐ)',
      'HH chung, chưa vào phải trả (VNĐ)',
    ]);
    expect(sheet1?.getRow(4).getCell(23).value).toBe('Phải trả (VNĐ)');
    expect(sheet1?.getRow(4).getCell(24).value).toBe('Đã trả (VNĐ)');
    expect(sheet1?.getRow(4).getCell(25).value).toBe('Còn lại phải trả (VNĐ)');
    expect(sheet1?.getRow(4).getCell(26).value).toBe('Ghi chú trả');
    expect(sheet1?.getRow(4).getCell(27).value).toBe('Thuế GTGT (VNĐ)');
    expect(sheet1?.getRow(4).getCell(28).value).toBe('Doanh thu (VNĐ)');
    expect(sheet1?.getRow(4).getCell(29).value).toBe('Chi phí / Giá vốn (VNĐ)');
    expect(sheet1?.getRow(4).getCell(30).value).toBe('Lợi nhuận gộp (VNĐ)');
    expect(sheet1?.getRow(4).getCell(31).value).toBe('Biên LN (%)');

    // Row 5 Data & Formulas:
    const s1Row5 = sheet1?.getRow(5);
    expect(s1Row5?.getCell(11).value).toBe(0); // Phải thu BH
    expect(s1Row5?.getCell(12).value).toBe(20000000); // Phải thu KH
    expect(s1Row5?.getCell(14).value).toEqual(
      expect.objectContaining({ formula: 'SUM(K5:M5)', result: 20000000 }),
    ); // Phải thu
    expect(s1Row5?.getCell(15).value).toBe(15000000); // Đã thu (RECEIPT)
    expect(s1Row5?.getCell(16).value).toEqual(
      expect.objectContaining({ formula: 'N5-O5', result: 5000000 }),
    );
    // Ô Ghi chú thu có background màu pastel nhạt FFFFFBEB
    expect((s1Row5?.getCell(17).fill as any)?.fgColor?.argb).toBe('FFFFFBEB');

    expect(s1Row5?.getCell(18).value).toBe(9000000); // Chi phí nhân công (12M - 3M phụ tùng)
    expect(s1Row5?.getCell(19).value).toBe(3000000); // Chi phí phụ tùng (gvPt)
    expect(s1Row5?.getCell(23).value).toEqual(
      expect.objectContaining({ formula: 'SUM(R5:U5)', result: 12000000 }),
    ); // Phải trả
    expect(s1Row5?.getCell(24).value).toBe(10000000); // Đã trả (PAYMENT)
    expect(s1Row5?.getCell(25).value).toEqual(
      expect.objectContaining({ formula: 'W5-X5', result: 2000000 }),
    );
    // Ô Ghi chú trả có background màu pastel nhạt FFFFFBEB
    expect((s1Row5?.getCell(26).fill as any)?.fgColor?.argb).toBe('FFFFFBEB');

    expect(s1Row5?.getCell(30).value).toEqual(
      expect.objectContaining({ formula: 'AB5-AC5', result: 8000000 }),
    );
    expect(s1Row5?.getCell(31).value).toEqual(
      expect.objectContaining({
        formula: 'IF(AB5>0, AD5/AB5, 0)',
        result: 0.4,
      }),
    );
    // Sheet 1 Cột 26 (Biên LN): 40% thuộc Dải 4 (Khá / Tốt: 40% - 60%): màu xanh lá Green-200 FFBBF7D0
    expect((s1Row5?.getCell(31).fill as any)?.fgColor?.argb).toBe('FFBBF7D0');
    expect((s1Row5?.getCell(31).font as any)?.color?.argb).toBe('FF15803D');

    // 2. Kiểm tra Sheet 2: Theo dõi lãi lỗ (Rename từ Theo dõi PnL)
    const sheet2 = workbook.getWorksheet('Theo dõi lãi lỗ');
    expect(sheet2).toBeDefined();

    // Headers (16 columns): cột I (9) là Thuế GTGT, đứng ngay trái Tổng Doanh thu (J)
    expect(sheet2?.getRow(4).getCell(8).value).toBe('Doanh thu Công DV (VNĐ)');
    expect(sheet2?.getRow(4).getCell(9).value).toBe('Doanh thu Phụ tùng (VNĐ)');
    expect(sheet2?.getRow(4).getCell(10).value).toBe('Thuế GTGT (VNĐ)');
    expect(sheet2?.getRow(4).getCell(11).value).toBe('Tổng Doanh thu (VNĐ)');
    expect(sheet2?.getRow(4).getCell(12).value).toBe('Giá vốn Phụ tùng (VNĐ)');
    expect(sheet2?.getRow(4).getCell(13).value).toBe(
      'Chi phí thợ / Khác (VNĐ)',
    );
    expect(sheet2?.getRow(4).getCell(17).value).toBe('Tổng Chi phí (VNĐ)');
    expect(sheet2?.getRow(4).getCell(18).value).toBe('Lợi nhuận gộp (VNĐ)');
    expect(sheet2?.getRow(4).getCell(19).value).toBe('Biên LN (%)');
    expect(sheet2?.getRow(4).getCell(20).value).toBe('Chi nhánh'); // Cột 20 là Chi nhánh

    // Row 5 Data & Formulas (công thức tham chiếu đúng vị trí cột sau khi chèn VAT):
    const s2Row5 = sheet2?.getRow(5);
    expect(s2Row5?.getCell(11).value).toEqual(
      expect.objectContaining({ formula: 'H5+I5', result: 20000000 }),
    );
    expect(s2Row5?.getCell(17).value).toEqual(
      expect.objectContaining({ formula: 'L5+M5+N5+O5+P5', result: 12000000 }),
    );
    expect(s2Row5?.getCell(18).value).toEqual(
      expect.objectContaining({ formula: 'K5-Q5', result: 8000000 }),
    );
    expect(s2Row5?.getCell(19).value).toEqual(
      expect.objectContaining({
        formula: 'IF(K5>0, R5/K5, 0)',
        result: 0.4,
      }),
    );
    // Biên LN 40% thuộc Dải 4 (Khá / Tốt: 40% - 60%): màu xanh lá Green-200 FFBBF7D0
    expect((s2Row5?.getCell(19).fill as any)?.fgColor?.argb).toBe('FFBBF7D0');
    expect((s2Row5?.getCell(19).font as any)?.color?.argb).toBe('FF15803D');

    // 3. Kiểm tra Sheet 3: Chi tiết DV & Phụ tùng
    const sheet3 = workbook.getWorksheet('Chi tiết DV & Phụ tùng');
    expect(sheet3).toBeDefined();
    expect(sheet3?.rowCount).toBeGreaterThanOrEqual(6);
  });

  it('should correctly evaluate PnL as "Lãi" with formula and 5-range margin highlight in Theo dõi lãi lỗ', async () => {
    // Giả lập case giống dòng 9 trong ảnh của user: Doanh thu 115M, Chi phí 0, loiNhuan trong DB = 0
    mockCaseRepo.createQueryBuilder.mockReturnValueOnce({
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      leftJoinAndMapOne: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([
        {
          id: 'case-row-9',
          hdPhieuDichVuId: 'hd-9',
          soChungTu: 'PDV-ROW-9',
          bienSoXe: '51B-12345',
          khachHangCode: 'KH-9',
          khachHangName: 'Công ty ABC',
          branchExternalId: 'CN-1',
          classification: 'SUA_CHUA_CHUNG',
          ngayTiepNhan: new Date('2026-09-30'),
          ngayHoanThanhCongViec: new Date('2026-09-30'),
          tienCoThue: 115000000,
          tienDaThanhToan: 115000000,
          tienConPhaiThanhToan: 0,
          doanhThu: '0.00', // Mô phỏng đúng bug KGara lưu '0.00' khi chưa chốt giá vốn
          chiPhi: '0.00',
          loiNhuan: '0.00',
          tenTinhTrangDichVu: 'Hoàn tất',
        },
      ]),
    });

    const buffer = await service.exportCompletedCasesExcel({});
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);

    const sheet2 = workbook.getWorksheet('Theo dõi lãi lỗ');
    const row5 = sheet2?.getRow(5);

    // Lợi nhuận gộp phải là 115M
    expect(row5?.getCell(18).value).toEqual(
      expect.objectContaining({ formula: 'K5-Q5', result: 115000000 }),
    );
    // Biên LN phải là 100% (1.0)
    expect(row5?.getCell(19).value).toEqual(
      expect.objectContaining({ formula: 'IF(K5>0, R5/K5, 0)', result: 1 }),
    );
    // Biên LN 100% thuộc Dải 6 (Xuất sắc / Siêu LN: >= 80%): màu tím phong lan FFE9D5FF, chữ tím FF6B21A8
    expect((row5?.getCell(19).fill as any)?.fgColor?.argb).toBe('FFE9D5FF');
    expect((row5?.getCell(19).font as any)?.color?.argb).toBe('FF6B21A8');
    // Cột 20 là Chi nhánh
    expect(sheet2?.getRow(4).getCell(20).value).toBe('Chi nhánh');

    // Màu nhóm Sheet 2: Doanh thu (J) xanh lục, Chi phí (M) đỏ hồng, khác nhau
    // header dòng 4, thân bảng từ dòng 5 (palette dùng lại từ Sheet 1)
    expect((sheet2?.getRow(4).getCell(11).fill as any)?.fgColor?.argb).toBe(
      'FF047857',
    );
    expect((row5?.getCell(11).fill as any)?.fgColor?.argb).toBe('FFECFDF5');
    expect((sheet2?.getRow(4).getCell(17).fill as any)?.fgColor?.argb).toBe(
      'FFBE123C',
    );
    expect((row5?.getCell(17).fill as any)?.fgColor?.argb).toBe('FFFFF1F2');
    // Cột ngoài nhóm (Số phiếu) giữ màu header mặc định, không lấy màu nhóm
    expect((sheet2?.getRow(4).getCell(2).fill as any)?.fgColor?.argb).toBe(
      'FF334155',
    );
  });

  it('should verify all 6 margin color tiers for styleMarginCell directly', () => {
    const { styleMarginCell } = require('../helpers/kgara-excel-style.helper');
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Test');
    const row = sheet.addRow(['margin']);

    // Dải 1: Âm / Lỗ (< 0%)
    styleMarginCell(row.getCell(1), -5);
    expect((row.getCell(1).fill as any)?.fgColor?.argb).toBe('FFFECACA');
    expect((row.getCell(1).font as any)?.color?.argb).toBe('FF991B1B');

    // Dải 2: Hòa vốn / Biên rất thấp (0% - < 20%)
    styleMarginCell(row.getCell(1), 10);
    expect((row.getCell(1).fill as any)?.fgColor?.argb).toBe('FFFED7AA');
    expect((row.getCell(1).font as any)?.color?.argb).toBe('FF9A3412');

    // Dải 3: Trung bình (20% - < 40%)
    styleMarginCell(row.getCell(1), 30.8);
    expect((row.getCell(1).fill as any)?.fgColor?.argb).toBe('FFBAE6FD');
    expect((row.getCell(1).font as any)?.color?.argb).toBe('FF0369A1');

    // Dải 4: Khá / Lãi tốt (40% - < 60%)
    styleMarginCell(row.getCell(1), 58);
    expect((row.getCell(1).fill as any)?.fgColor?.argb).toBe('FFBBF7D0');
    expect((row.getCell(1).font as any)?.color?.argb).toBe('FF15803D');

    // Dải 5: Rất cao (60% - < 80%)
    styleMarginCell(row.getCell(1), 79.1);
    expect((row.getCell(1).fill as any)?.fgColor?.argb).toBe('FF99F6E4');
    expect((row.getCell(1).font as any)?.color?.argb).toBe('FF0F766E');

    // Dải 6: Xuất sắc / Siêu LN (>= 80%)
    styleMarginCell(row.getCell(1), 100);
    expect((row.getCell(1).fill as any)?.fgColor?.argb).toBe('FFE9D5FF');
    expect((row.getCell(1).font as any)?.color?.argb).toBe('FF6B21A8');
  });

  describe('mode by-current-filter', () => {
    const getQb = () =>
      mockCaseRepo.createQueryBuilder.mock.results.slice(-1)[0].value;

    beforeEach(() => {
      jest.clearAllMocks();
    });

    it('join danh mục (cat) để bộ lọc Phân loại/Danh mục không lỗi SQL', async () => {
      await service.exportCompletedCasesExcel({
        mode: 'by-current-filter',
        filtersStr: JSON.stringify({ classification: ['OJ'] }),
      });

      const qb = getQb();
      expect(qb.leftJoinAndSelect).toHaveBeenCalledWith('case.category', 'cat');
    });

    it('không có sorts thì dùng thứ tự mặc định của bảng (ngày phát sinh trước)', async () => {
      await service.exportCompletedCasesExcel({
        mode: 'by-current-filter',
        filtersStr: '{}',
      });

      const qb = getQb();
      expect(qb.orderBy).toHaveBeenCalledWith(
        'case.ngayPhatSinh',
        'DESC',
        'NULLS LAST',
      );
      expect(qb.orderBy).not.toHaveBeenCalledWith(
        'case.ngayHoanThanhCongViec',
        'DESC',
        'NULLS LAST',
      );
    });

    it('bỏ điều kiện "phiếu kết thúc" và lọc kỳ theo ngày phát sinh như bảng', async () => {
      await service.exportCompletedCasesExcel({
        mode: 'by-current-filter',
        date_from: '2026-03-01',
        date_to: '2026-03-31',
        date_type: 'completion_date',
        classification: 'OJ',
        status: 'completed',
        filtersStr: '{}',
      });

      const qb = getQb();
      const conditions = qb.andWhere.mock.calls.map((c: any[]) => String(c[0]));
      expect(
        conditions.some((c: string) => c.includes('tinhTrangDichVu')),
      ).toBe(false);
      expect(conditions.some((c: string) => c.includes('classification'))).toBe(
        false,
      );
      expect(conditions).toContain('case.ngayPhatSinh >= :fromDate');
      expect(conditions).toContain('case.ngayPhatSinh <= :toDate');
    });

    it('áp dụng sorts của bảng thay cho thứ tự mặc định', async () => {
      await service.exportCompletedCasesExcel({
        mode: 'by-current-filter',
        sorts: ['-doanhThu'],
      });

      const qb = getQb();
      expect(qb.orderBy).toHaveBeenCalledWith(
        'case.doanhThu',
        'DESC',
        'NULLS LAST',
      );
      expect(qb.orderBy).not.toHaveBeenCalledWith(
        'case.ngayHoanThanhCongViec',
        'DESC',
        'NULLS LAST',
      );
    });

    it('chế độ theo kỳ giữ điều kiện phiếu kết thúc và bỏ qua sorts', async () => {
      await service.exportCompletedCasesExcel({
        mode: 'by-period',
        sorts: ['-doanhThu'],
        classification: 'OJ',
      });

      const qb = getQb();
      expect(
        qb.andWhere.mock.calls.some((c: any[]) => c[0] instanceof Object),
      ).toBe(true);
      expect(qb.andWhere).toHaveBeenCalledWith(
        'case.classification = :classification',
        {
          classification: 'OJ',
        },
      );
      expect(qb.orderBy).toHaveBeenCalledWith(
        'case.ngayHoanThanhCongViec',
        'DESC',
        'NULLS LAST',
      );
    });
  });

  describe('Dashboard (sheet đầu tiên)', () => {
    const load = async (buffer: Buffer) => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer as any);
      return wb;
    };

    it('Dashboard nằm đầu file, trước 3 sheet cũ', async () => {
      const wb = await load(
        await service.exportCompletedCasesExcel({
          date_from: '2026-03-01',
          date_to: '2026-03-31',
          branchId: 'CN-1',
        }),
      );
      expect(wb.worksheets.map((w) => w.name)).toEqual([
        'Dashboard',
        'Bảng kê phiếu kết thúc',
        'Theo dõi lãi lỗ',
        'Chi tiết DV & Phụ tùng',
      ]);
      const dash = wb.getWorksheet('Dashboard')!;
      expect(dash.getCell('A1').value).toBe('Dashboard bảng kê phiếu dịch vụ');
      expect(dash.getCell('A2').value).toBe('Kỳ: 01/03/2026 - 31/03/2026');
      expect(dash.getCell('A3').value).toBe('Chi nhánh: Chi nhánh Quận 1');
      expect(dash.getCell('A4').value).toBe('Chế độ: Theo kỳ');
    });

    it('KPI là công thức tham chiếu Sheet 1 và khớp tổng của sheet đó', async () => {
      const wb = await load(
        await service.exportCompletedCasesExcel({
          date_from: '2026-03-01',
          date_to: '2026-03-31',
        }),
      );
      const dash = wb.getWorksheet('Dashboard')!;
      const sheet1 = wb.getWorksheet('Bảng kê phiếu kết thúc')!;
      const value = (addr: string) => dash.getCell(addr).value as any;

      expect(dash.getCell('A7').value).toBe(1);
      expect(value('E7')).toMatchObject({
        formula: "SUM('Bảng kê phiếu kết thúc'!AB5:AB5)",
        result: 20000000,
      });
      expect(value('I7')).toMatchObject({ result: 12000000 });
      expect(value('M7')).toMatchObject({ result: 8000000 });
      expect(value('A10').result).toBeCloseTo(0.4, 6);

      // Tổng Sheet 1 (hàng 1) bằng KPI Dashboard
      expect((sheet1.getRow(1).getCell('AB').value as any).result).toBe(
        value('E7').result,
      );
    });

    it('có chart: theo thời gian (combo), dòng tiền thực tế và dự kiến (column), phân loại (doughnut), top khách hàng (bar)', async () => {
      const buffer = await service.exportCompletedCasesExcel({
        date_from: '2026-03-01',
        date_to: '2026-03-31',
      });
      const zip = await JSZip.loadAsync(buffer);
      const parts = Object.keys(zip.files).filter((p) =>
        /^xl\/charts\/chart\d+\.xml$/.test(p),
      );
      expect(parts).toHaveLength(4);

      const xmls = await Promise.all(
        parts.map((p) => zip.file(p)!.async('string')),
      );
      expect(
        xmls.some(
          (x) => x.includes('<c:lineChart>') && x.includes('<c:barChart>'),
        ),
      ).toBe(true);
      expect(xmls.some((x) => x.includes('<c:doughnutChart>'))).toBe(true);
      expect(xmls.some((x) => x.includes('<c:barDir val="bar"/>'))).toBe(true);
      // Chart dòng tiền có chuỗi Dự thu và Dự chi
      expect(xmls.join('')).toContain('Dự thu');
      expect(xmls.join('')).toContain('Dự chi');
      // Kỳ 31 ngày → gộp theo ngày (5/3 → "05/03")
      expect(xmls.join('')).toContain('05/03');
    });

    it('thẻ DỰ THU, DỰ CHI và cột Dự thu/Dự chi lấy từ sổ quỹ Hub theo phiếu dịch vụ', async () => {
      const wb = await load(
        await service.exportCompletedCasesExcel({
          date_from: '2026-03-01',
          date_to: '2026-03-31',
        }),
      );
      const dash = wb.getWorksheet('Dashboard')!;
      const cardValue = (label: string) => {
        let found: ExcelJS.Cell | undefined;
        dash.eachRow((r) =>
          r.eachCell((c) => {
            if (c.value === label) found = c;
          }),
        );
        expect(found).toBeDefined();
        return (dash.getCell(found!.row + 1, found!.col).value as any).result;
      };
      expect(cardValue('DỰ THU')).toBe(300000);
      expect(cardValue('DỰ CHI')).toBe(150000);

      const sheet = wb.getWorksheet('Bảng kê phiếu kết thúc')!;
      const header = sheet.getRow(4).values as unknown[];
      expect(
        sheet.getRow(5).getCell(header.indexOf('Dự thu (VNĐ)')).value,
      ).toBe(300000);
      expect(
        sheet.getRow(5).getCell(header.indexOf('Dự chi (VNĐ)')).value,
      ).toBe(150000);
    });

    it('theo filter hiện tại: tiêu đề chế độ và gộp theo ngày phát sinh', async () => {
      const wb = await load(
        await service.exportCompletedCasesExcel({ mode: 'by-current-filter' }),
      );
      expect(wb.getWorksheet('Dashboard')!.getCell('A2').value).toBe(
        'Kỳ: Tất cả',
      );
      expect(wb.getWorksheet('Dashboard')!.getCell('A4').value).toBe(
        'Chế độ: Theo filter hiện tại của bảng',
      );
    });
  });
  it('getLinkedInvoiceVatMap: cộng VAT hóa đơn riêng, bỏ phiếu có hóa đơn dùng chung và hóa đơn thiếu VAT', async () => {
    const queryBuilder = {
      innerJoin: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue([
        {
          caseDbId: 'case-1',
          invoiceId: 'inv-1',
          vatAmount: '156000',
          sharedCaseCount: '1',
        },
        {
          caseDbId: 'case-1',
          invoiceId: 'inv-4',
          vatAmount: '50',
          sharedCaseCount: '1',
        },
        {
          caseDbId: 'case-2',
          invoiceId: 'inv-2',
          vatAmount: '100',
          sharedCaseCount: '2',
        },
        {
          caseDbId: 'case-3',
          invoiceId: 'inv-3',
          vatAmount: null,
          sharedCaseCount: '1',
        },
      ]),
    };
    mockLinkedInvoiceRepo.createQueryBuilder.mockReturnValueOnce(queryBuilder);

    const map = await service['getLinkedInvoiceVatMap']([
      'case-1',
      'case-2',
      'case-3',
    ]);

    expect(map).toEqual({ 'case-1': 156050 });
  });
});
