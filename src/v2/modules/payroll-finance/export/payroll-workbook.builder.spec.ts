import * as ExcelJS from 'exceljs';
import { SEED_SETTINGS } from '@/migrations/20270102100000-create-payroll-finance';
import {
  computePayslip,
  type StatutorySettings,
} from '@/v2/core/engines/payroll';
import type { PayrollLine, PayrollSheet } from '../payroll.types';
import { buildPayrollWorkbook } from './payroll-workbook.builder';

const terms = {
  baseSalary: 26_000_000,
  insured: false,
  insuranceSalary: 0,
  allowances: [],
  dependents: 0,
  taxMethod: 'NONE' as const,
};
const line = (employeeCode: string, workDays: number): PayrollLine => ({
  employeeId: employeeCode,
  employeeCode,
  fullName: employeeCode,
  employmentType: null,
  terms,
  attendance: {
    work: workDays,
    paidLeave: 0,
    holiday: 0,
    unpaid: 0,
    overtime: { weekday: 0, restDay: 0, holiday: 0 },
    overtimeTotal: 0,
  },
  items: [{ kind: 'ADVANCE', amount: 1_000_000, note: null }],
  result: computePayslip(
    {
      terms,
      standardDays: 26,
      workDays,
      overtime: { weekday: 0, restDay: 0, holiday: 0 },
      items: { ADVANCE: 1_000_000 },
    },
    SEED_SETTINGS[0].rules as StatutorySettings,
  ),
  costs: [],
});

describe('bảng lương Excel', () => {
  it('đủ dòng, cột thực lĩnh có dòng tổng là công thức', async () => {
    const buffer = await buildPayrollWorkbook({
      period: '2027-01',
      branch: { id: 'dt', code: 'ĐT', name: 'Đào Trí' },
      status: 'DRAFT',
      standardDays: 26,
      lines: [line('NV1', 26), line('NV2', 13)],
    } as unknown as PayrollSheet);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    expect(ws.getCell(1, 1).value).toContain('01/2027 - Đào Trí');
    expect(ws.getCell(2, 1).value).toContain('Bản nháp');
    const headers = ws.getRow(4).values as string[];
    const net = headers.indexOf('Thực lĩnh');
    expect(ws.getCell(5, net).value).toBe(25_000_000);
    expect(ws.getCell(7, net).value).toMatchObject({
      formula: expect.stringMatching(/^SUM\([A-Z]+5:[A-Z]+6\)$/) as string,
      result: 37_000_000,
    });
  });
});
