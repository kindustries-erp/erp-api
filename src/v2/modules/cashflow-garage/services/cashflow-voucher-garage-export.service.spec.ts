import {
  BadRequestException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import * as ExcelJS from 'exceljs';

import type { CashflowVoucherGarageRow } from '../dto/cashflow-voucher-garage.types';
import {
  CASHFLOW_EXPORT_MAX_ROWS,
  CashflowVoucherGarageExportService,
  cashflowExportFileName,
  describeCashflowFilter,
} from './cashflow-voucher-garage-export.service';
import type { CashflowVoucherGarageQueryService } from './cashflow-voucher-garage-query.service';

const row = (
  over: Partial<CashflowVoucherGarageRow> = {},
): CashflowVoucherGarageRow => ({
  id: 'v1',
  procurementOrderId: null,
  branchExternalId: null,
  voucherCode: 'PT-GARA-261120-001',
  voucherType: 'RECEIPT',
  direction: 'IN',
  status: 'PAID',
  transDate: '2026-11-20',
  amount: 1500000,
  caseId: 'c1',
  caseCode: null,
  licensePlate: '51A12345',
  paymentMethod: 'Tiền mặt',
  paymentContent: 'Thu tiền sửa chữa',
  partnerName: 'Khách A',
  payerType: 'KH',
  otherNote: null,
  note: null,
  source: 'MANUAL',
  createdBy: null,
  cashflowManagementId: null,
  isAutoExpected: false,
  createdAt: '2026-11-20T03:00:00.000Z',
  qrCompanyAccountId: null,
  qrBankBin: null,
  qrBankCode: null,
  qrAccountNumber: null,
  qrAccountName: null,
  qrTransferContent: null,
  warnings: [],
  ...over,
});

function build(rows: CashflowVoucherGarageRow[] | Error) {
  const query = {
    findForExport:
      rows instanceof Error
        ? jest.fn().mockRejectedValue(rows)
        : jest.fn().mockResolvedValue(rows),
  };
  const service = new CashflowVoucherGarageExportService(
    query as unknown as CashflowVoucherGarageQueryService,
  );
  return { service, query };
}

async function readSheet(buffer: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as never);
  return wb.worksheets[0];
}

describe('CashflowVoucherGarageExportService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('lấy dòng theo đúng bộ lọc, chi nhánh và giới hạn', async () => {
    const { service, query } = build([row()]);
    const dto = { date_from: '2026-11-01', voucherType: 'RECEIPT' } as never;
    await service.build('b1', dto);
    expect(query.findForExport).toHaveBeenCalledWith(
      { date_from: '2026-11-01', voucherType: 'RECEIPT', branchId: 'b1' },
      CASHFLOW_EXPORT_MAX_ROWS + 1,
    );
  });

  it('tách cột Thu / Chi, nhãn trạng thái theo loại, dòng tổng', async () => {
    const { service } = build([
      row(),
      row({
        id: 'v2',
        voucherType: 'PAYMENT',
        status: 'EXPECTED',
        amount: 400000,
      }),
    ]);
    const ws = await readSheet(await service.build(undefined, {} as never));
    expect(ws.getRow(3).getCell(6).value).toBe('Thu');
    expect(ws.getRow(4).getCell(5).value).toBe('Đã thu');
    expect(ws.getRow(4).getCell(6).value).toBe(1500000);
    expect(ws.getRow(4).getCell(7).value).toBe(0);
    expect(ws.getRow(5).getCell(5).value).toBe('Dự chi');
    expect(ws.getRow(5).getCell(7).value).toBe(400000);
    const total = ws.getRow(6);
    expect(total.getCell(1).value).toBe('Tổng');
    expect(total.getCell(6).value).toMatchObject({ result: 1500000 });
    expect(total.getCell(7).value).toMatchObject({ result: 400000 });
  });

  it('quá giới hạn dòng → báo lọc hẹp lại', async () => {
    const { service } = build(
      Array.from({ length: CASHFLOW_EXPORT_MAX_ROWS + 1 }, () => row()),
    );
    await expect(service.build(undefined, {} as never)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('lỗi không phải HTTP → câu chung, không lộ chi tiết', async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { service } = build(new Error('connection string lộ ra'));
    const run = (
      service as unknown as {
        safeBuild: (b: undefined, d: object) => Promise<Buffer>;
      }
    ).safeBuild(undefined, {});
    await expect(run).rejects.toBeInstanceOf(InternalServerErrorException);
    await expect(run).rejects.toThrow('Xuất Excel thất bại');
  });

  it('tên file và mô tả kỳ', () => {
    expect(cashflowExportFileName(new Date(2026, 10, 20, 9, 5, 0))).toMatch(
      /^Bang_ke_thu_chi_garage_.+\.xlsx$/,
    );
    expect(
      describeCashflowFilter({
        date_from: '2026-11-01',
        date_to: '2026-11-30',
      } as never),
    ).toBe('Kỳ: 01/11/2026 – 30/11/2026');
    expect(describeCashflowFilter({} as never)).toBe('Kỳ: toàn bộ');
  });
});
