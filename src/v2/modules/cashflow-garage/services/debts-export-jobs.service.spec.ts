import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import type { DebtGroupRow } from '../dto/debt-group-row.dto';
import {
  DEBT_EXPORT_MAX_ROWS,
  DebtsExportJobsService,
  describeDebtExport,
  debtExportFileName,
} from './debts-export-jobs.service';

const row = (over: Partial<DebtGroupRow>): DebtGroupRow =>
  ({
    groupBy: 'vehicle',
    groupKey: '51A-1',
    groupLabel: '51A-1',
    licensePlates: ['51A-1'],
    customerNames: 'An',
    partyNames: 'An, Bảo Việt',
    accountKey: 'MAIN',
    branchExternalId: null,
    caseCount: 1,
    totalAmount: 100,
    paidAmount: 40,
    balanceAmount: 60,
    customerBalance: 20,
    insurerBalance: 40,
    supplierBalance: 0,
    commissionBalance: 0,
    latestDate: '2026-10-01',
    oldestDate: '2026-10-01',
    maxAgingDays: 10,
    aging0_30: 60,
    aging31_60: 0,
    aging61_90: 0,
    agingOver90: 0,
    ...over,
  }) as DebtGroupRow;

function makeService(total = 2) {
  const page = (items: DebtGroupRow[]) =>
    jest.fn().mockResolvedValue({ items, pagination: { total } });
  const customers = {
    findPage: page([row({}), row({ groupKey: '51A-2', groupLabel: '51A-2' })]),
  };
  const suppliers = {
    findPage: page([
      row({ supplierBalance: 60, customerBalance: 0, insurerBalance: 0 }),
    ]),
  };
  const service = new DebtsExportJobsService(
    customers as never,
    suppliers as never,
  );
  return { service, customers, suppliers };
}

const readWorkbook = async (buf: Buffer) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  return wb;
};

describe('DebtsExportJobsService (đọc sổ nợ)', () => {
  it('customers: đọc service phải thu với bộ lọc của bảng, chi nhánh ERP, mặc định gộp theo xe', async () => {
    const { service, customers, suppliers } = makeService();
    const buf = await service.build(
      'customers',
      { scope: 'all', date_from: '2026-08-01', search: 'An' },
      'b1',
    );

    expect(customers.findPage).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: 'all',
        search: 'An',
        branchId: 'b1',
        from: '2026-08-01',
        page: 1,
        pageSize: 200,
      }),
    );
    expect(suppliers.findPage).not.toHaveBeenCalled();
    const wb = await readWorkbook(buf);
    const ws = wb.getWorksheet('Phai_thu')!;
    expect(ws.getCell(3, 2).value).toBe('Biển số');
    expect(ws.getRow(3).values).toEqual(
      expect.arrayContaining([
        'Khách tổng',
        'Khách đã thu',
        'Bảo hiểm còn lại',
        'Còn phải thu',
      ]),
    );
    expect(ws.getCell(4, 2).value).toBe('51A-1');
    expect(ws.getCell(6, 1).value).toBe('Tổng');
    expect(ws.getCell(2, 1).text).toContain('Gộp theo xe');
  });

  it('all: hai sheet; phải trả có phần NCC, hoa hồng; dòng tổng là công thức SUM', async () => {
    const { service } = makeService(1);
    const wb = await readWorkbook(
      await service.build('all', { groupBy: 'customer' }, undefined),
    );
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Phai_thu', 'Phai_tra']);
    const pay = wb.getWorksheet('Phai_tra')!;
    expect(pay.getCell(3, 2).value).toBe('Khách hàng');
    expect(pay.getRow(3).values).toEqual(
      expect.arrayContaining([
        'NCC tổng',
        'NCC đã trả',
        'Hoa hồng còn lại',
        'Còn phải trả',
      ]),
    );
    const totalRow = pay.getRow(5);
    const formulas = (totalRow.values as unknown[]).filter(
      (v) => v && typeof v === 'object' && 'formula' in (v as object),
    );
    expect(formulas.length).toBeGreaterThan(0);
  });

  it('all theo tháng: phải thu theo tháng (MM/YYYY), phải trả vẫn theo xe', async () => {
    const { service, customers, suppliers } = makeService(1);
    customers.findPage.mockResolvedValue({
      items: [
        row({ groupBy: 'month', groupKey: '2026-08', groupLabel: '2026-08' }),
      ],
      pagination: { total: 1 },
    });
    const wb = await readWorkbook(
      await service.build('all', { groupBy: 'month' }, undefined),
    );
    const rec = wb.getWorksheet('Phai_thu')!;
    expect(rec.getCell(3, 2).value).toBe('Tháng');
    expect(rec.getCell(3, 3).value).toBe('Số phiếu');
    expect(rec.getCell(4, 2).value).toBe('08/2026');
    expect(rec.getCell(2, 1).text).toContain('Gộp theo tháng');
    expect(suppliers.findPage).toHaveBeenCalledWith(
      expect.objectContaining({ groupBy: 'vehicle' }),
    );
    const pay = wb.getWorksheet('Phai_tra')!;
    expect(pay.getCell(3, 2).value).toBe('Biển số');
    expect(pay.getCell(2, 1).text).toContain('Gộp theo xe');
  });

  it('đọc hết các trang tới đủ tổng số dòng', async () => {
    const customers = {
      findPage: jest
        .fn()
        .mockResolvedValueOnce({ items: [row({})], pagination: { total: 2 } })
        .mockResolvedValueOnce({
          items: [row({ groupKey: 'x' })],
          pagination: { total: 2 },
        }),
    };
    const service = new DebtsExportJobsService(customers as never, {} as never);
    await service.build('customers', {}, undefined);
    expect(customers.findPage).toHaveBeenCalledTimes(2);
    expect(customers.findPage.mock.calls[1][0].page).toBe(2);
  });

  it('quá giới hạn dòng thì báo lọc hẹp lại', async () => {
    const { service } = makeService(DEBT_EXPORT_MAX_ROWS + 1);
    await expect(
      service.build('customers', {}, undefined),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('start: thiếu user thì từ chối; fingerprint gồm chi nhánh và groupBy', async () => {
    const { service } = makeService();
    expect(() => service.start('customers', {}, 'b1', '')).toThrow(
      BadRequestException,
    );

    // Mỗi user chỉ chạy 1 job: phải đợi job xong trước khi so fingerprint.
    const startAndWait = async (
      query: Parameters<typeof service.start>[1],
      branchId: string,
    ) => {
      const started = service.start('customers', query, branchId, 'u1');
      while (service.runner('customers').getJobSnapshotForUser('u1')) {
        await new Promise((r) => setTimeout(r, 5));
      }
      return started;
    };
    const a = await startAndWait({}, 'b1');
    const same = await startAndWait({}, 'b1');
    const b = await startAndWait({}, 'b2');
    const c = await startAndWait({ groupBy: 'customer' }, 'b1');
    expect(same.jobId).toBe(a.jobId);
    expect(b.jobId).not.toBe(a.jobId);
    expect(c.jobId).not.toBe(a.jobId);
    expect(service.runner('customers')).not.toBe(service.runner('suppliers'));
    service.onModuleDestroy();
  });

  it('tên file và mô tả bộ lọc', () => {
    expect(
      debtExportFileName('suppliers', new Date(2026, 11, 3, 9, 5)),
    ).toMatch(/^Cong_no_phai_tra_garage_.*\.xlsx$/);
    expect(
      describeDebtExport({
        groupBy: 'party',
        date_from: '2026-08-01',
        scope: 'all',
      }),
    ).toBe(
      'Gộp theo đối tượng · Ngày tính nợ: 2026-08-01 – … · Phạm vi: tất cả',
    );
  });
});
