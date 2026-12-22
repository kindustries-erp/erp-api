import { toExportListFilter } from './case-export.filter';

describe('toExportListFilter', () => {
  it('theo bộ lọc hiện tại: chuyển nguyên tham số list, bỏ điều kiện của chế độ theo kỳ', () => {
    expect(
      toExportListFilter('B1', {
        mode: 'by-current-filter',
        date_from: '2026-01-01',
        search: '51A',
        sort: '-revenue',
        column_filters: '{"status":["CANCELLED"]}',
        classification: 'KHAC',
        status: 'completed',
      }),
    ).toEqual({
      branchId: 'B1',
      from: '2026-01-01',
      search: '51A',
      sort: '-revenue',
      column_filters: '{"status":["CANCELLED"]}',
    });
  });

  it('theo kỳ: mặc định phiếu hoàn thành, lọc theo ngày hoàn thành', () => {
    const f = toExportListFilter(undefined, {
      mode: 'by-period',
      date_from: '2026-10-01',
      date_to: '2026-10-31',
    });
    expect(JSON.parse(f.column_filters as string)).toEqual({
      status: ['COMPLETED'],
    });
    expect(JSON.parse(f.date_ranges as string)).toEqual({
      completedAt: { from: '2026-10-01', to: '2026-10-31' },
    });
    expect(f.sort).toBe('-completedAt,-issuedAt,-caseCode');
    // `from`/`to` của list lọc ngày phát sinh nên không được dùng ở chế độ này.
    expect(f.from).toBeUndefined();
  });

  it('theo kỳ: mọi trạng thái, ngày tiếp nhận, xe ngoài gồm cả hai mã', () => {
    const f = toExportListFilter(undefined, {
      mode: 'by-period',
      status: 'all',
      date_type: 'case_date',
      date_from: '2026-10-01',
      classification: 'OJ_NGOAI',
    });
    expect(JSON.parse(f.column_filters as string)).toEqual({
      classification: ['OJ', 'OJ_NGOAI'],
    });
    expect(Object.keys(JSON.parse(f.date_ranges as string))).toEqual([
      'caseDate',
    ]);
  });

  it('phân loại ALL và thiếu kỳ thì không thêm điều kiện', () => {
    const f = toExportListFilter(undefined, {
      mode: 'by-period',
      status: 'all',
      classification: 'ALL',
    });
    expect(f.column_filters).toBe('{}');
    expect(f.date_ranges).toBeUndefined();
  });

  it('caseSource đi theo cả hai chế độ để file khớp tab đang mở', () => {
    expect(
      toExportListFilter('B1', {
        mode: 'by-current-filter',
        caseSource: 'KGARA_OJ' as never,
      }).caseSource,
    ).toBe('KGARA_OJ');
    expect(
      toExportListFilter('B1', {
        mode: 'by-period',
        caseSource: 'REGULAR' as never,
      }).caseSource,
    ).toBe('REGULAR');
  });
});
