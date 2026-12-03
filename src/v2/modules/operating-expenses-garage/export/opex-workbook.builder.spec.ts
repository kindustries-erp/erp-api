import * as ExcelJS from 'exceljs';

import type { OperatingExpenseGarageResponseDto } from '../dto/operating-expense-garage-response.dto';
import {
  OpexCostGroup,
  OpexSource,
} from '../entities/operating-expense-garage.enums';
import {
  buildOpexWorkbook,
  OPEX_EXPORT_COLUMNS,
} from './opex-workbook.builder';

const row = (
  over: Partial<OperatingExpenseGarageResponseDto> = {},
): OperatingExpenseGarageResponseDto => ({
  id: 'o-1',
  extraData: {},
  periodYear: 2026,
  periodMonth: 3,
  period: '03/2026',
  periodStart: '2026-03-01',
  categoryKey: 'DIEN_NUOC',
  categoryName: 'Điện nước',
  costGroup: OpexCostGroup.OPEX,
  amount: '1500000.00',
  ojAmount: '200000.00',
  source: OpexSource.KGARA_V1,
  isReadOnly: false,
  branchIds: ['b-1'],
  branches: [{ id: 'b-1', code: 'PQ', name: 'Phổ Quang' }],
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});

async function read(buffer: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  return wb.getWorksheet('Bang_ke_chi_phi')!;
}

describe('buildOpexWorkbook', () => {
  it('tiêu đề, cột, dữ liệu dạng số, nhãn nhóm/nguồn, dòng tổng SUM', async () => {
    const ws = await read(
      await buildOpexWorkbook(
        [
          row(),
          row({
            id: 'o-2',
            amount: '-500000.00',
            ojAmount: '0.00',
            costGroup: OpexCostGroup.COMMISSION,
            source: OpexSource.NATIVE,
            isReadOnly: true,
          }),
        ],
        { title: 'BẢNG KÊ', subtitle: 'Kỳ: toàn bộ' },
      ),
    );
    expect(ws.getCell('A1').value).toBe('BẢNG KÊ');
    expect(ws.getCell('A2').value).toBe('Kỳ: toàn bộ');
    expect(ws.getRow(3).getCell(6).value).toBe('Số tiền');
    expect(ws.getRow(4).getCell(1).value).toBe(1);
    expect(ws.getRow(4).getCell(3).value).toBe('Chi phí vận hành');
    expect(ws.getRow(4).getCell(6).value).toBe(1500000);
    expect(ws.getRow(4).getCell(10).value).toBe('PQ');
    expect(ws.getRow(5).getCell(3).value).toBe('Hoa hồng');
    expect(ws.getRow(5).getCell(11).value).toBe('Nhập V2');
    expect(ws.getRow(5).getCell(12).value).toBe('Có');
    const total = ws.getRow(6).getCell(6).value as {
      formula: string;
      result: number;
    };
    expect(total.formula).toBe('SUM(F4:F5)');
    expect(total.result).toBe(1000000);
    expect(OPEX_EXPORT_COLUMNS).toHaveLength(13);
  });

  it('không có dòng thì tổng là 0', async () => {
    const ws = await read(await buildOpexWorkbook([], { title: 'X' }));
    expect(ws.getRow(4).getCell(1).value).toBe('Tổng');
    expect(ws.getRow(4).getCell(6).value).toBe(0);
  });
});
