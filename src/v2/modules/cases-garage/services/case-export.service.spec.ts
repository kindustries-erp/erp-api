import { CaseExportService } from './case-export.service';
import { buildCaseWorkbook } from '../export/case-workbook.builder';

jest.mock('../export/case-workbook.builder', () => ({
  buildCaseWorkbook: jest.fn().mockResolvedValue(Buffer.from('x')),
}));

function setup() {
  const items = [
    { id: 'a', revenue: 100, cost: 40, payableAmount: 40 },
    { id: 'b', revenue: null, cost: null, payableAmount: null },
  ];
  const list = {
    findAll: jest.fn().mockResolvedValue({ items, lines: new Map() }),
  };
  const legacy = { read: jest.fn().mockResolvedValue(new Map()) };
  const enrichment = {
    branchNames: jest.fn().mockResolvedValue(new Map([['B1', 'CN 1']])),
  };
  const service = new CaseExportService(
    list as never,
    legacy as never,
    enrichment as never,
  );
  return { service, list, legacy };
}

describe('CaseExportService', () => {
  it('lấy dòng qua truy vấn danh sách theo chi nhánh, chỉ đọc V1 cho id trong kết quả', async () => {
    const t = setup();
    const out = await t.service.build('B1', {
      mode: 'by-current-filter',
      sort: '-revenue',
      selectedColumns: ['caseCode'],
    });
    expect(t.list.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ branchId: 'B1', sort: '-revenue' }),
    );
    expect(t.legacy.read).toHaveBeenCalledWith(['a', 'b']);
    expect(out.caseCount).toBe(2);
    const [rows, meta, columns] = jest.mocked(buildCaseWorkbook).mock.calls[0];
    expect(rows[0].costSplit.unreconciled).toBe(40);
    expect(rows[1].costSplit.unreconciled).toBeNull();
    expect(meta).toMatchObject({
      branchLabel: 'CN 1',
      byCurrentFilter: true,
      dateBasis: 'issued',
    });
    expect(columns).toEqual(['caseCode']);
  });

  it.each([
    [undefined, 'completion'],
    ['case_date' as const, 'received'],
  ])('theo kỳ, loại ngày %s xếp biểu đồ theo %s', async (dateType, basis) => {
    jest.mocked(buildCaseWorkbook).mockClear();
    await setup().service.build(undefined, {
      mode: 'by-period',
      date_type: dateType,
    });
    expect(jest.mocked(buildCaseWorkbook).mock.calls[0][1].dateBasis).toBe(
      basis,
    );
  });
});
