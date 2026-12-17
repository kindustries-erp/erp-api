import * as ExcelJS from 'exceljs';
import {
  buildSheet1CompletedCases,
  buildSheet2PnlTracking,
  resolveCompletedCasesColumns,
  SHEET1_NAME,
} from './kgara-completed-cases-sheet.builder';
import {
  CASE_PNL_COLUMNS,
  COMPLETED_CASES_COLUMNS,
  COMPLETED_CASES_EXPORT_COLUMN_KEYS,
} from './kgara-excel-style.helper';

const sampleCase = {
  id: 'case-1',
  soChungTu: 'PDV-001',
  bienSoXe: '51A-99999',
  khachHangCode: 'KH-1',
  khachHangName: 'Nguyễn Văn A',
  tenTinhTrangDichVu: 'Hoàn tất',
  ngayTiepNhan: new Date('2026-03-01'),
  ngayHoanThanhCongViec: new Date('2026-03-05'),
  tienCoThue: 20000000,
  tienDaThanhToan: 15000000,
  doanhThu: 20000000,
  chiPhi: 12000000,
  branchExternalId: 'CN-1',
};

const headersOf = (sheet: ExcelJS.Worksheet): string[] =>
  (sheet.getRow(4).values as unknown[]).slice(1).map(String);

const build = (selectedColumns?: string[]) => {
  const workbook = new ExcelJS.Workbook();
  const summary = buildSheet1CompletedCases(
    workbook,
    [sampleCase],
    {},
    {},
    {},
    undefined,
    {},
    selectedColumns,
  );
  const sheet = workbook.getWorksheet(SHEET1_NAME) as ExcelJS.Worksheet;
  return { sheet, summary };
};

describe('resolveCompletedCasesColumns', () => {
  it('trả về toàn bộ cột khi không có lựa chọn hoặc key không khớp', () => {
    expect(resolveCompletedCasesColumns()).toBe(COMPLETED_CASES_COLUMNS);
    expect(resolveCompletedCasesColumns([])).toBe(COMPLETED_CASES_COLUMNS);
    expect(resolveCompletedCasesColumns(['khong-ton-tai'])).toBe(
      COMPLETED_CASES_COLUMNS,
    );
  });

  it('giữ thứ tự cột gốc khi lọc theo lựa chọn', () => {
    const columns = resolveCompletedCasesColumns(['doanhThu', 'soChungTu']);
    expect(columns.map((c) => c.key)).toEqual(['soChungTu', 'doanhThu']);
  });
});

describe('buildSheet1CompletedCases với selectedColumns', () => {
  it('xuất đúng cột đã chọn ở header và trả về danh sách cột thực tế', () => {
    const { sheet, summary } = build(['soChungTu', 'doanhThu', 'chiPhi']);

    const expectedHeaders = ['soChungTu', 'doanhThu', 'chiPhi'].map(
      (key) => COMPLETED_CASES_COLUMNS.find((c) => c.key === key)?.header,
    );
    expect(headersOf(sheet)).toEqual(expectedHeaders);
    expect(summary.columns.map((c) => c.key)).toEqual([
      'soChungTu',
      'doanhThu',
      'chiPhi',
    ]);
  });

  it('giữ nguyên toàn bộ cột khi không truyền lựa chọn', () => {
    const { sheet, summary } = build();

    expect(sheet.columnCount).toBe(COMPLETED_CASES_COLUMNS.length);
    expect(summary.columns).toBe(COMPLETED_CASES_COLUMNS);
  });

  it('tính lợi nhuận bằng công thức khi đủ cột nguồn', () => {
    const { sheet } = build(['doanhThu', 'chiPhi', 'loiNhuan']);
    const profitCell = sheet.getRow(5).getCell(3).value as {
      formula: string;
      result: number;
    };

    expect(profitCell.formula).toBe('A5-B5');
    expect(profitCell.result).toBe(8000000);
  });

  it('chỉ giữ giá trị khi thiếu cột nguồn của công thức', () => {
    const { sheet } = build(['soChungTu', 'conPhaiThu']);
    const receivableCell = sheet.getRow(5).getCell(2).value;

    expect(typeof receivableCell).toBe('number');
  });
});

describe('cột đã trả của Sheet 1', () => {
  it('đã trả = settlement PAYMENT + hoa hồng đã trả, còn phải trả trừ cả hai', () => {
    const workbook = new ExcelJS.Workbook();
    const { sums } = buildSheet1CompletedCases(
      workbook,
      [{ ...sampleCase, paidAdjustment: 1000000 }],
      {},
      {},
      { 'case-1': { receipts: 0, payments: 4000000, hasReceipt: false } },
      undefined,
      {},
      ['phaiTra', 'daTra', 'conPhaiTra'],
    );

    expect(sums.daTra).toBe(5000000);
    expect(sums.conPhaiTra).toBe(7000000);
  });
});

describe('tên khách trên phiếu ở Sheet 1', () => {
  it('xuất tên danh mục và tên trên phiếu ở hai cột riêng', () => {
    const workbook = new ExcelJS.Workbook();
    buildSheet1CompletedCases(
      workbook,
      [{ ...sampleCase, khachHangName: 'ACTR', tenKhachHang: 'SAILUN' }],
      {},
      {},
      {},
      undefined,
      {},
      ['khachHangName', 'tenKhachHang'],
    );
    const sheet = workbook.getWorksheet(SHEET1_NAME) as ExcelJS.Worksheet;
    expect(headersOf(sheet)).toEqual(['Tên khách hàng', 'Tên trên phiếu']);
    expect(sheet.getRow(5).getCell(1).value).toBe('ACTR');
    expect(sheet.getRow(5).getCell(2).value).toBe('SAILUN');
  });
});

describe('cột tùy chọn của Sheet 1', () => {
  const optionalCase = {
    ...sampleCase,
    createdAt: new Date('2026-03-02T08:30:00'),
    updatedAt: new Date('2026-03-06T17:45:00'),
    dataAsOf: null,
    excludeFromReports: true,
    excludeFromDebt: false,
    rawData: { TienThueKH: 1800000 },
  };

  const buildOptional = (selectedColumns?: string[]) => {
    const workbook = new ExcelJS.Workbook();
    const summary = buildSheet1CompletedCases(
      workbook,
      [optionalCase],
      {},
      {},
      {},
      undefined,
      {},
      selectedColumns,
    );
    return {
      sheet: workbook.getWorksheet(SHEET1_NAME) as ExcelJS.Worksheet,
      summary,
    };
  };

  it('không chọn thì chỉ có 35 cột mặc định, Thuế GTGT đứng ngay trái Doanh thu', () => {
    const keys = resolveCompletedCasesColumns().map((c) => c.key);
    expect(keys).toHaveLength(35);
    expect(keys.indexOf('tenKhachHang')).toBe(
      keys.indexOf('khachHangName') + 1,
    );
    expect(keys.indexOf('vatAmount')).toBe(keys.indexOf('doanhThu') - 1);
    expect(keys).not.toContain('exclusionRules');
  });

  it('chọn cột tùy chọn thì xuất đúng giá trị và cộng tổng thuế GTGT', () => {
    const { sheet, summary } = buildOptional([
      'vatAmount',
      'exclusionRules',
      'createdAt',
    ]);

    expect(summary.columns.map((c) => c.key)).toEqual([
      'vatAmount',
      'exclusionRules',
      'createdAt',
    ]);
    expect(sheet.getRow(5).getCell(1).value).toBe(1800000);
    expect(sheet.getRow(5).getCell(2).value).toBe('Loại khỏi báo cáo');
    const created = sheet.getRow(5).getCell(3);
    expect(created.value).toEqual(new Date(Date.UTC(2026, 2, 2, 8, 30)));
    expect(created.numFmt).toBe('dd/mm/yyyy hh:mm');
    expect(summary.sums.vatAmount).toBe(1800000);
  });

  it('chọn 5 cột xe và đối tượng thanh toán thì xuất đúng, thiếu dữ liệu ra —', () => {
    const keys = [
      'soKhung',
      'hangXe',
      'dongXe',
      'namSanXuat',
      'doiTuongThanhToan',
    ];
    const build = (data: Record<string, unknown>) => {
      const workbook = new ExcelJS.Workbook();
      buildSheet1CompletedCases(
        workbook,
        [{ ...sampleCase, ...data }],
        {},
        {},
        {},
        undefined,
        {},
        keys,
      );
      const row = (
        workbook.getWorksheet(SHEET1_NAME) as ExcelJS.Worksheet
      ).getRow(5);
      return keys.map((_, i) => row.getCell(i + 1).value);
    };

    expect(
      build({
        soKhung: ' RLV123 ',
        hangXeName: 'VinFast',
        hangXeCode: 'VF',
        dongXeName: null,
        dongXeCode: 'VF8',
        namSanXuat: 2024,
        doiTuongThanhToanName: 'Bảo hiểm A',
      }),
    ).toEqual(['RLV123', 'VinFast', 'VF8', 2024, 'Bảo hiểm A']);
    expect(build({})).toEqual(['—', '—', '—', '—', '—']);
  });

  it('5 cột xe nằm trong khóa hợp lệ nhưng không thuộc 31 cột mặc định', () => {
    const defaults = resolveCompletedCasesColumns().map((c) => c.key);
    for (const key of [
      'soKhung',
      'hangXe',
      'dongXe',
      'namSanXuat',
      'doiTuongThanhToan',
    ]) {
      expect(defaults).not.toContain(key);
      expect(COMPLETED_CASES_EXPORT_COLUMN_KEYS).toContain(key);
    }
  });

  it('phiếu không có TienThue vẫn ra thuế GTGT theo chênh lệch 8% của dòng dịch vụ', () => {
    const workbook = new ExcelJS.Workbook();
    const serviceLinesMap = new Map([
      ['hd-gr-0046', [{ tienCoThue: 1950000, tienChuaThue: 1950000 }]],
    ]);
    const summary = buildSheet1CompletedCases(
      workbook,
      [
        {
          ...sampleCase,
          hdPhieuDichVuId: 'hd-gr-0046',
          tienCoThue: 2106000,
          rawData: {},
        },
      ],
      {},
      {},
      {},
      serviceLinesMap,
      {},
      ['vatAmount'],
    );
    const sheet = workbook.getWorksheet(SHEET1_NAME) as ExcelJS.Worksheet;

    expect(sheet.getRow(5).getCell(1).value).toBe(156000);
    expect(summary.sums.vatAmount).toBe(156000);
  });

  it('VAT hóa đơn liên kết (map) ưu tiên hơn nguồn dự phòng từ dòng dịch vụ', () => {
    const workbook = new ExcelJS.Workbook();
    const serviceLinesMap = new Map([
      ['hd-gr-0046', [{ tienCoThue: 1950000, tienChuaThue: 1950000 }]],
    ]);
    const summary = buildSheet1CompletedCases(
      workbook,
      [
        {
          ...sampleCase,
          hdPhieuDichVuId: 'hd-gr-0046',
          tienCoThue: 2106000,
          rawData: {},
        },
      ],
      {},
      {},
      {},
      serviceLinesMap,
      {},
      ['vatAmount'],
      { [sampleCase.id]: 156000 },
    );
    const sheet = workbook.getWorksheet(SHEET1_NAME) as ExcelJS.Worksheet;

    expect(sheet.getRow(5).getCell(1).value).toBe(156000);
    expect(summary.sums.vatAmount).toBe(156000);
  });

  it('dataAsOf rỗng để ô trống', () => {
    const { sheet } = buildOptional(['dataAsOf']);
    expect(sheet.getRow(5).getCell(1).value).toBeNull();
  });
});

describe('Sheet 1: cột ngày thật và màu nhóm', () => {
  const build = () => {
    const workbook = new ExcelJS.Workbook();
    const summary = buildSheet1CompletedCases(
      workbook,
      [
        {
          ...sampleCase,
          ngayTiepNhan: new Date(2026, 2, 1),
          ngayHoanThanhCongViec: null,
        },
      ],
      {},
      {},
      {},
      undefined,
      {},
    );
    const sheet = workbook.getWorksheet(SHEET1_NAME) as ExcelJS.Worksheet;
    const colOf = (key: string) =>
      summary.columns.findIndex((c) => c.key === key) + 1;
    const argbOf = (cell: ExcelJS.Cell) =>
      (cell.fill as ExcelJS.FillPattern).fgColor?.argb;
    return { sheet, colOf, argbOf };
  };

  it('ngày tiếp nhận là kiểu ngày thật với định dạng dd/mm/yyyy', () => {
    const { sheet, colOf } = build();
    const cell = sheet.getRow(5).getCell(colOf('ngayTiepNhan'));
    expect(cell.value).toBeInstanceOf(Date);
    expect(cell.numFmt).toBe('dd/mm/yyyy');
    expect((cell.value as Date).getUTCDate()).toBe(1);
    expect((cell.value as Date).getUTCMonth()).toBe(2);
  });

  it('ngày hoàn thành trống để ô trống', () => {
    const { sheet, colOf } = build();
    expect(
      sheet.getRow(5).getCell(colOf('ngayHoanThanhCongViec')).value,
    ).toBeNull();
  });

  it('header theo nhóm: Phải thu lục, Phải trả hồng, Doanh thu tím', () => {
    const { sheet, colOf, argbOf } = build();
    expect(argbOf(sheet.getRow(4).getCell(colOf('phaiThu')))).toBe('FF047857');
    expect(argbOf(sheet.getRow(4).getCell(colOf('chiPhiNhanCong')))).toBe(
      'FFBE123C',
    );
    expect(argbOf(sheet.getRow(4).getCell(colOf('doanhThu')))).toBe('FF6D28D9');
  });

  it('ghi chú giữ nền kem, không bị ghi đè bởi màu nhóm Phải thu', () => {
    const { sheet, colOf, argbOf } = build();
    expect(argbOf(sheet.getRow(5).getCell(colOf('ghiChuThu')))).toBe(
      'FFFFFBEB',
    );
  });
});

describe('Sheet 1: phân biệt OJ và OJ có gắn hóa đơn', () => {
  const labelOf = (over: Record<string, unknown>) => {
    const workbook = new ExcelJS.Workbook();
    const summary = buildSheet1CompletedCases(
      workbook,
      [{ ...sampleCase, ...over }],
      {},
      {},
      {},
      undefined,
      {},
      ['classification'],
    );
    const sheet = workbook.getWorksheet(SHEET1_NAME) as ExcelJS.Worksheet;
    return {
      cell: sheet.getRow(5).getCell(1).value,
      dashboard: summary.rows[0].classification,
    };
  };

  it('OJ có hóa đơn đầu ra mang nhãn riêng, cả ở dòng dashboard', () => {
    expect(labelOf({ classification: 'OJ', ojHasInvoice: true })).toEqual({
      cell: 'Xe ngoài (OJ) · Có hóa đơn',
      dashboard: 'Xe ngoài (OJ) · Có hóa đơn',
    });
  });

  it('OJ chưa gắn hóa đơn giữ nhãn cũ', () => {
    expect(labelOf({ classification: 'OJ', ojHasInvoice: false }).cell).toBe(
      'Xe ngoài (OJ)',
    );
  });

  it('phiếu chưa phân loại vẫn mang nhãn mặc định cũ', () => {
    expect(labelOf({ classification: null }).cell).toBe('Sửa chữa chung');
  });
});

describe('cột hoa hồng của Sheet 1 và Sheet 2', () => {
  const completedCase = {
    id: 'case-hh',
    soChungTu: 'GR-HH',
    tinhTrangDichVu: 3,
    doanhThu: 10000,
    chiPhi: 5000,
    tienCoThue: 10000,
    rawData: {
      TienFeedback: 1000,
      TienHoaHongBaoHiem: 200,
      TienHoaHongMoiGioi: 300,
    },
  };
  const valueOf = (sheet: ExcelJS.Worksheet, key: string) => {
    const cell = sheet.getRow(5).getCell(key).value as
      | number
      | { result: number };
    return typeof cell === 'number' ? cell : cell.result;
  };
  const keys = ['hhMoiGioi', 'hhGiamDinh', 'hhChung'];

  it('Sheet 1: HH chung vào chi phí và lãi, không vào phải trả; nhân công đã tách 3 khoản', () => {
    const workbook = new ExcelJS.Workbook();
    const { sums } = buildSheet1CompletedCases(
      workbook,
      [completedCase],
      {},
      {},
      {},
    );
    const sheet = workbook.getWorksheet(SHEET1_NAME)!;
    sheet.columns.forEach((column, i) => {
      column.key = COMPLETED_CASES_COLUMNS[i].key;
    });

    expect(keys.map((key) => valueOf(sheet, key))).toEqual([300, 200, 1000]);
    expect(valueOf(sheet, 'chiPhiNhanCong')).toBe(4500);
    expect(valueOf(sheet, 'phaiTra')).toBe(5000);
    expect(sheet.getRow(5).getCell('phaiTra').value).toMatchObject({
      formula: expect.any(String),
    });
    expect(valueOf(sheet, 'chiPhi')).toBe(6000);
    expect(valueOf(sheet, 'loiNhuan')).toBe(4000);
    expect(sums).toMatchObject({ hhChung: 1000, chiPhi: 6000 });
  });

  describe('phần phải thu chưa phân bên', () => {
    const insured = {
      ...completedCase,
      rawData: {
        XeLamBaoHiem: true,
        TienThanhToanKH: 0,
        TienThanhToanBH: 9000,
        TienFeedback: 1000,
      },
    };
    const cellsOf = (selected?: string[]) => {
      const workbook = new ExcelJS.Workbook();
      const { columns } = buildSheet1CompletedCases(
        workbook,
        [insured],
        {},
        {},
        {},
        undefined,
        {},
        selected,
      );
      const sheet = workbook.getWorksheet(SHEET1_NAME)!;
      sheet.columns.forEach((column, i) => {
        column.key = columns[i].key;
      });
      return (key: string) => sheet.getRow(5).getCell(key).value;
    };

    it('KH, BH giữ số KGara; ô Phải thu cộng cả cột chưa phân bên', () => {
      const cell = cellsOf();

      expect(cell('phaiThuKhachHang')).toBe(0);
      expect(cell('phaiThuBaoHiem')).toBe(9000);
      expect(cell('phaiThuChuaPhanBen')).toBe(1000);
      expect(cell('phaiThu')).toMatchObject({
        formula: expect.stringMatching(/^SUM\(/),
        result: 10000,
      });
    });

    it('không xuất cột chưa phân bên thì ô Phải thu ghi đúng tổng phiếu', () => {
      const cell = cellsOf(['phaiThuBaoHiem', 'phaiThuKhachHang', 'phaiThu']);

      expect(cell('phaiThu')).toBe(10000);
    });
  });

  it('Sheet 2: tổng chi phí gồm HH chung và vẫn cộng được từ các cột', () => {
    const workbook = new ExcelJS.Workbook();
    buildSheet2PnlTracking(workbook, [completedCase], {}, new Map());
    const sheet = workbook.getWorksheet('Theo dõi lãi lỗ')!;
    sheet.columns.forEach((column, i) => {
      column.key = CASE_PNL_COLUMNS[i].key;
    });

    expect(keys.map((key) => valueOf(sheet, key))).toEqual([300, 200, 1000]);
    expect(valueOf(sheet, 'chiPhiKhac')).toBe(4500);
    expect(sheet.getRow(5).getCell('chiPhi').value).toMatchObject({
      result: 6000,
      formula: expect.any(String),
    });
    expect(valueOf(sheet, 'loiNhuan')).toBe(4000);
  });
});
